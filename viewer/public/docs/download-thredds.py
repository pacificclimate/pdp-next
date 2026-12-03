#!/usr/bin/env python3
"""List and download PCIC THREDDS files using only Python's standard library."""

import argparse
from http.client import HTTPException, IncompleteRead
from pathlib import Path
import re
import sys
import time
from urllib.error import HTTPError
from urllib.parse import quote, unquote, urljoin, urlsplit, urlunsplit
from urllib.request import Request, urlopen
import xml.etree.ElementTree as ET

USER_AGENT = "PDP-Next-THREDDS-Downloader/1.0"
CHUNK_SIZE = 1024 * 1024
PROGRESS_INTERVAL = 5
MAX_CATALOG_BYTES = 16 * 1024 * 1024


class IncompleteTransferError(OSError):
    pass


class CatalogTreeBuilder(ET.TreeBuilder):
    def doctype(self, name, pubid, system):
        raise ValueError("Catalog XML must not contain a DTD or entity declarations")


def retry(operation, attempts=3):
    for attempt in range(attempts):
        try:
            return operation()
        except (OSError, HTTPException) as error:
            if isinstance(error, HTTPError) and error.code not in (408, 429) and not 500 <= error.code < 600:
                raise
            if attempt + 1 == attempts:
                raise
            if isinstance(error, HTTPError):
                error.close()
            delay = 2 ** attempt
            print(f"Request failed: {error}. Retrying in {delay}s ({attempt + 2}/{attempts})…",
                  file=sys.stderr, flush=True)
            time.sleep(delay)


def read_catalog(url):
    def read():
        request = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/xml, text/xml"})
        with urlopen(request, timeout=60) as response:
            body = response.read(MAX_CATALOG_BYTES + 1)
        if len(body) > MAX_CATALOG_BYTES:
            raise ValueError("Catalog exceeds 16 MiB; choose a smaller collection catalog")
        return body

    body = retry(read)
    if re.match(br"\s*(?:<!doctype\s+html\b|<html\b)", body, re.IGNORECASE):
        raise ValueError("That looks like a browser-view page. Use the catalog.xml URL instead of catalog.html.")
    try:
        root = ET.fromstring(body, parser=ET.XMLParser(target=CatalogTreeBuilder()))
    except ET.ParseError as error:
        raise ValueError("That does not look like catalog XML. Did you use a browser-view link? "
                         "Choose the catalog.xml URL instead of catalog.html.") from error
    if root.tag.rsplit("}", 1)[-1] != "catalog":
        raise ValueError("That does not look like a THREDDS XML catalog. "
                         "Use catalog.xml instead of the browser-view link.")
    return root


FREQUENCIES = {
    "day": "day", "daily": "day",
    "mon": "mon", "month": "mon", "monthly": "mon",
    "ann": "annual", "annual": "annual", "yr": "annual", "yearly": "annual",
    "seas": "seas", "seasonal": "seas",
    "aclim": "annClim", "aclimmean": "annClim", "annclim": "annClim",
    "annualclimatology": "annClim",
    "mclim": "monClim", "mclimmean": "monClim", "monclim": "monClim",
    "monthlyclimatology": "monClim",
    "sclim": "seasClim", "sclimmean": "seasClim", "seasclim": "seasClim",
    "seasonalclimatology": "seasClim",
}


def normalize_frequency(value):
    return FREQUENCIES.get(re.sub(r"[\s_-]", "", value.casefold()))


def normalize_variable(value):
    value = value.casefold()
    return {"ppt": "pr", "tmax": "tasmax", "tmin": "tasmin"}.get(value, value)


def filename_fields(url):
    """Read known PCIC filename conventions without fetching viewer metadata."""
    name = unquote(urlsplit(url).path.rsplit("/", 1)[-1])
    tokens = re.sub(r"\.(?:nc|nc4)$", "", name, flags=re.IGNORECASE).split("_")
    fields = {key: set() for key in ("ssp", "scenario", "variable", "model", "frequency")}
    vicgl = re.fullmatch(r"allwsbc\.(.+)\.\d{4}to\d{4}\.([^.]+)\.(?:nc|nc4)", name, re.IGNORECASE)
    if vicgl:
        fields["variable"].add(normalize_variable(vicgl[2]))
        fields["frequency"].add("day")
        forcing = vicgl[1]
        if forcing.casefold() == "tps_gridded_obs_init":
            fields["model"].update(("pnwnamet", "tps_gridded_obs_init"))
            fields["scenario"].add("historical")
        else:
            gcm = re.fullmatch(r"(.+)_(rcp\d+|ssp\d+)_r\d+i\d+p\d+(?:f\d+)?", forcing, re.IGNORECASE)
            if gcm:
                fields["model"].add(gcm[1].casefold())
                fields["scenario"].add(gcm[2].casefold())
                if gcm[2].casefold().startswith("ssp"):
                    fields["ssp"].add(gcm[2].casefold())
        return fields
    if len(tokens) > 1 and (frequency := normalize_frequency(tokens[1])):
        fields["frequency"].add(frequency)
        fields["variable"].update(normalize_variable(code) for code in tokens[0].split("+"))
        # CMIP files place model and experiment immediately before the run ID.
        for index, token in enumerate(tokens):
            if index >= 2 and re.fullmatch(r"r\d+i\d+p\d+(?:f\d+)?", token):
                fields["model"].add(tokens[index - 2].casefold())
                fields["scenario"].update(part.casefold() for part in tokens[index - 1].split("+"))
                fields["ssp"].update(part for part in fields["scenario"] if re.fullmatch(r"ssp\d+", part))
                break
        if len(tokens) > 2 and tokens[2].casefold() == "prism":
            fields["model"].add("prism")
            fields["scenario"].add("historical")
        if "_".join(tokens[2:]).casefold().startswith("pcic_blended_observations_v1_"):
            fields["model"].update(("pcic_blend_v1", "pcic-blend"))
            fields["scenario"].add("historical")
    elif len(tokens) > 3 and tokens[0].casefold() == "bc" and tokens[2].casefold() == "monthly":
        fields["frequency"].add("mon")
        fields["variable"].add(normalize_variable(tokens[1]))
        fields["model"].add("prism")
        fields["scenario"].add("historical")
    elif tokens[0].casefold() in ("anusplin", "pnwnamet") and len(tokens) > 1:
        fields["variable"].add(normalize_variable(tokens[1]))
        fields["frequency"].add("day")
        fields["scenario"].add("historical")
        if tokens[0].casefold() == "anusplin":
            fields["model"].update(("anusplin", "anusplin_cda_v2012.1"))
        else:
            fields["model"].update(("pnwnamet", "tps_nwna_v1"))
    return fields


def filter_urls(urls, ssps=(), variables=(), models=(), frequencies=(), scenarios=()):
    requested = {
        "ssp": {value.casefold() for value in ssps},
        "scenario": {value.casefold() for value in scenarios},
        "variable": {normalize_variable(value) for value in variables},
        "model": {value.casefold() for value in models},
        "frequency": set(),
    }
    for value in frequencies:
        frequency = normalize_frequency(value)
        if not frequency:
            raise ValueError(f"Unknown frequency: {value}")
        requested["frequency"].add(frequency)
    if not any(requested.values()):
        return list(urls)
    selected = []
    for url in urls:
        fields = filename_fields(url)
        if all(not values or values & fields[key] for key, values in requested.items()):
            selected.append(url)
    return selected


def catalog_urls(catalog_url, recursive=False):
    """Return unique full-file URLs, optionally following child catalogs."""
    parsed = urlsplit(catalog_url)
    if parsed.path.casefold().endswith(".html"):
        raise ValueError("Use the catalog.xml URL instead of the browser-view catalog.html link")
    if parsed.scheme not in ("https", "http") or not parsed.netloc:
        raise ValueError("Use an HTTP(S) THREDDS catalog.xml URL")
    if "/catalog/" in parsed.path:
        root_path = parsed.path.split("/catalog/", 1)[0] + "/"
    elif parsed.path.endswith("/catalog.xml"):
        root_path = parsed.path[:-len("catalog.xml")]
    else:
        raise ValueError("Use an HTTP(S) THREDDS catalog.xml URL")
    public_root = urlunsplit((parsed.scheme, parsed.netloc, root_path, "", ""))
    pending, visited, urls = [catalog_url], set(), set()
    while pending:
        current = pending.pop()
        if current in visited:
            continue
        visited.add(current)
        catalog = read_catalog(current)
        scans = aggregations = children = 0
        for node in catalog.iter():
            tag = node.tag.rsplit("}", 1)[-1]
            path = node.get("urlPath", "")
            if tag in ("dataset", "access") and path.casefold().endswith((".nc", ".nc4")):
                urls.add(public_root + "fileServer/" + quote(unquote(path.lstrip("/")), safe="/"))
            elif tag == "dataset" and path.casefold().endswith(".ncml"):
                aggregations += 1
            elif tag == "datasetScan":
                scans += 1
            elif tag == "catalogRef":
                if not recursive:
                    children += 1
                    continue
                href = node.get("{http://www.w3.org/1999/xlink}href")
                if not href:
                    continue
                child = urljoin(current, href)
                # Some deployments advertise backend paths behind a public proxy.
                if href.startswith("/thredds/catalog/"):
                    child = public_root + "catalog/" + href.split("/thredds/catalog/", 1)[1]
                target = urlsplit(child)
                if (target.scheme, target.netloc) != (parsed.scheme, parsed.netloc):
                    print(f"Warning: skipping child catalog on another server: {child}", file=sys.stderr)
                    continue
                pending.append(child)
        if aggregations:
            print(f"Warning: {current} includes {aggregations} NcML definition(s), which are not "
                  "original NetCDF file downloads. Use the app for metadata and subsets.", file=sys.stderr)
        if scans:
            print(f"Warning: {current} includes datasetScan definitions. Use the server's generated "
                  "client catalog.xml rather than its configuration catalog.", file=sys.stderr)
        if children:
            print(f"Warning: {current} references child catalogs; add --recursive to include their files.",
                  file=sys.stderr)
    return sorted(urls)


def local_path(url, directory):
    """Save the original filename directly in the chosen download directory."""
    parsed = urlsplit(url)
    if parsed.scheme not in ("https", "http") or not parsed.netloc:
        raise ValueError("Manifest entries must be HTTP(S) URLs")
    parts = [unquote(part) for part in parsed.path.split("/") if part]
    if not parts or any(part in (".", "..") for part in parts):
        raise ValueError("Invalid file path in manifest")
    reserved = {"CON", "PRN", "AUX", "NUL"} | {
        prefix + str(number) for prefix in ("COM", "LPT") for number in range(1, 10)
    }
    filename = quote(parts[-1], safe="_-+")
    if filename.endswith("."):
        filename = filename.rstrip(".") + "%2E" * (len(filename) - len(filename.rstrip(".")))
    if filename.split(".", 1)[0].upper() in reserved:
        filename = "_" + filename
    return Path(directory) / filename


def validate_destinations(urls, directory):
    owners = {}
    for url in urls:
        destination = local_path(url, directory)
        for path in (destination, destination.with_name(destination.name + ".part")):
            key = str(path.absolute()).casefold()
            if key in owners and owners[key] != url:
                raise ValueError(f"Filename collision: {destination.name}. "
                                 "Use separate manifests or destination folders for these URLs.")
            owners[key] = url


def print_progress(done, total):
    if total is None:
        message = f"  {done:,} bytes downloaded (total size unknown)"
    else:
        percent = 100 * done / total if total else 100
        message = f"  {done:,} / {total:,} bytes ({percent:.1f}%)"
    print(message, flush=True)


def download_file(url, directory, attempts=3):
    return retry(lambda: download_attempt(url, directory), attempts=attempts)


def download_attempt(url, directory):
    destination = local_path(url, directory)
    if destination.exists():
        print("Already downloaded:", destination)
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    partial = destination.with_name(destination.name + ".part")
    offset = partial.stat().st_size if partial.exists() else 0
    headers = {"User-Agent": USER_AGENT}
    if offset:
        headers["Range"] = f"bytes={offset}-"
    request = Request(url, headers=headers)
    try:
        response = urlopen(request, timeout=60)
    except HTTPError as error:
        if error.code != 416:
            raise
        with error:
            match = re.fullmatch(r"bytes \*/(\d+)", error.headers.get("Content-Range", ""))
            if offset and match and int(match[1]) == offset:
                partial.replace(destination)
                print(f"Completed partial file: {destination} ({offset:,} bytes)", flush=True)
                return
        raise ValueError("The server rejected the resume position. Partial file retained; "
                         "check whether the remote file changed before restarting it.") from error
    with response:
        if response.status == 206:
            match = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)", response.headers.get("Content-Range", ""))
            if not match or int(match[1]) != offset or not offset <= int(match[2]) < int(match[3]):
                raise ValueError("Unexpected byte range; partial file was retained")
            expected = int(match[3])
            mode = "ab" if offset else "wb"
        elif response.status == 200:
            mode = "wb"  # Restart when the server does not support resume.
            offset = 0
            length = response.headers.get("Content-Length")
            expected = int(length) if length is not None else None
        else:
            raise ValueError(f"Unexpected HTTP status: {response.status}")
        print("Downloading:", url, flush=True)
        print("Saving to:", destination.absolute(), flush=True)
        print_progress(offset, expected)
        done = offset
        last_report = time.monotonic()
        with partial.open(mode) as output:
            while True:
                try:
                    chunk = response.read(CHUNK_SIZE)
                except IncompleteRead as error:
                    output.write(error.partial)
                    raise IncompleteTransferError("Transfer ended early; partial file retained") from error
                if not chunk:
                    break
                output.write(chunk)
                done += len(chunk)
                now = time.monotonic()
                if now - last_report >= PROGRESS_INTERVAL:
                    print_progress(done, expected)
                    last_report = now
    if expected is not None and partial.stat().st_size != expected:
        raise IncompleteTransferError("Incomplete transfer; partial file retained for resume")
    partial.replace(destination)
    print_progress(done, expected)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    catalog = commands.add_parser("catalog", help="Save full-file URLs from a catalog")
    catalog.add_argument("url")
    catalog.add_argument("--output", default="urls.txt")
    catalog.add_argument("--recursive", action="store_true", help="Also follow child catalogs")
    catalog.add_argument("--scenario", "--ssp", dest="scenario", action="append", default=[],
                         help="Scenario ID, e.g. ssp245, rcp45, or historical (repeatable; --ssp is an alias)")
    catalog.add_argument("--variable", action="append", default=[], help="Variable code, e.g. pr (repeatable)")
    catalog.add_argument("--model", action="append", default=[], help="Exact model name, e.g. ACCESS-CM2 (repeatable)")
    catalog.add_argument("--frequency", action="append", default=[],
                         help="day, mon, annual, seas, annClim, monClim, or seasClim (repeatable)")
    download = commands.add_parser("download", help="Download a reviewed URL list sequentially")
    download.add_argument("manifest")
    download.add_argument("--directory", default=".",
                          help="Destination directory (default: current working directory)")
    args = parser.parse_args()
    try:
        if args.command == "catalog":
            # Validate filter values before starting catalog requests.
            filter_urls([], frequencies=args.frequency)
            available = catalog_urls(args.url, args.recursive)
            if not available:
                raise ValueError("No original NetCDF files (.nc or .nc4) are directly downloadable from "
                                 "this catalog. Use a generated client catalog and --recursive for child "
                                 "catalogs; NcML definitions and datasetScan configurations are not data files.")
            urls = filter_urls(available,
                               scenarios=args.scenario, variables=args.variable,
                               models=args.model, frequencies=args.frequency)
            if not urls:
                raise ValueError(f"None of the {len(available)} available NetCDF files matched the filename filters.")
            Path(args.output).write_text("\n".join(urls) + "\n", encoding="utf-8")
            print(f"Saved {len(urls)} URLs to {args.output}. Review the list before downloading.")
        else:
            urls = [line.strip() for line in Path(args.manifest).read_text(encoding="utf-8-sig").splitlines()
                    if line.strip() and not line.lstrip().startswith("#")]
            if not urls:
                raise ValueError("The URL list is empty")
            urls = list(dict.fromkeys(urls))
            validate_destinations(urls, args.directory)
            for url in urls:
                download_file(url, args.directory)
    except KeyboardInterrupt:
        print("\nInterrupted; rerun to resume.", file=sys.stderr)
        return 130
    except (OSError, HTTPException, ValueError, ET.ParseError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
