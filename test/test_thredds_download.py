import importlib.util
from io import BytesIO, StringIO
from http.client import IncompleteRead
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError


SCRIPT = Path(__file__).parents[1] / "viewer/public/docs/download-thredds.py"
spec = importlib.util.spec_from_file_location("thredds_download", SCRIPT)
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)


class Response(BytesIO):
    def __init__(self, body, status=200, headers=None):
        super().__init__(body)
        self.status = status
        self.headers = headers or {}


class ThreddsDownloadTests(unittest.TestCase):
    def setUp(self):
        patcher = patch.object(helper.time, 'sleep')
        self.sleep = patcher.start()
        self.addCleanup(patcher.stop)

    def test_vicgl_variables_preserve_underscores_and_match_rcp_or_baseline(self):
        variables = ["BASEFLOW", "EVAP", "GLAC_AREA", "GLAC_MBAL", "GLAC_OUTFLOW",
                     "PET_NATVEG", "PREC", "RAINF", "RUNOFF", "SNOW_MELT",
                     "SOIL_MOIST_TOT", "SWE", "TRANSP_VEG"]
        for variable in variables:
            with self.subTest(variable=variable):
                gcm = f"https://example.org/data/vicgl/allwsbc.ACCESS1-0_rcp45_r1i1p1.1945to2099.{variable}.nc"
                baseline = f"https://example.org/data/vicgl/allwsbc.TPS_gridded_obs_init.1945to2099.{variable}.nc"
                self.assertEqual(helper.filter_urls([gcm, baseline], variables=[variable],
                                                   frequencies=["daily"], scenarios=["rcp45"],
                                                   models=["ACCESS1-0"]), [gcm])
                self.assertEqual(helper.filter_urls([gcm, baseline], variables=[variable.lower()],
                                                   frequencies=["day"], scenarios=["historical"],
                                                   models=["PNWNAmet"]), [baseline])
                self.assertEqual(helper.filter_urls([gcm, baseline], ssps=["ssp245"]), [])
        soil = "https://example.org/data/vicgl/allwsbc.ACCESS1-0_rcp45_r1i1p1.1945to2099.SOIL_MOIST_TOT.nc"
        self.assertEqual(helper.filter_urls([soil], variables=["SOIL_MOIST"]), [])

    def test_gridded_observation_sources_have_daily_frequency_and_metadata_model_names(self):
        cases = [
            ("anusplin_pr_final.nc", "pr", "ANUSPLIN_CDA_v2012.1"),
            ("PNWNAmet_wind.nc", "wind", "TPS_NWNA_v1"),
            ("tasmin_day_PCIC_Blended_Observations_v1_1950-2012.nc", "tasmin", "PCIC_BLEND_v1"),
        ]
        for name, variable, model in cases:
            url = "https://example.org/data/gridded_daily/" + name
            with self.subTest(name=name):
                self.assertEqual(helper.filter_urls([url], variables=[variable], models=[model],
                                                   frequencies=["day"], scenarios=["historical"]), [url])

    def test_cmip_rcp_and_ssp_scenarios_include_combined_historical_files(self):
        urls = [f"https://example.org/data/pr_day_BCCAQv2+ANUSPLIN300_CanESM2_historical+{scenario}_r1i1p1_19500101-21001231.nc"
                for scenario in ("rcp26", "rcp45", "rcp85")]
        self.assertEqual(helper.filter_urls(urls, scenarios=["RCP26", "rcp85"]), [urls[0], urls[2]])
        self.assertEqual(helper.filter_urls(urls, scenarios=["historical"]), urls)
        self.assertEqual(helper.filter_urls(urls, scenarios=["rcp4"]), [])

    def test_scenario_cli_accepts_vicgl_rcp_filters(self):
        url = "https://example.org/data/vicgl/allwsbc.CCSM4_rcp85_r2i1p1.1945to2099.SNOW_MELT.nc"
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "urls.txt"
            argv = ["helper", "catalog", "https://example.org/thredds/catalog.xml", "--scenario", "rcp85",
                    "--variable", "SNOW_MELT", "--frequency", "daily", "--output", str(output)]
            with patch.object(helper.sys, "argv", argv), patch.object(helper, "catalog_urls", return_value=[url]):
                self.assertEqual(helper.main(), 0)
            self.assertEqual(output.read_text().splitlines(), [url])

    def test_nc4_files_and_explicit_access_paths_are_listed(self):
        xml = b'''<catalog><dataset urlPath="data/pr_day_example.nc4"/>
          <dataset><access urlPath="data/tas_day_example.nc4"/></dataset></catalog>'''
        with patch.object(helper, "urlopen", return_value=Response(xml)):
            urls = helper.catalog_urls("https://example.org/thredds/catalog.xml")
        self.assertEqual(urls, ["https://example.org/thredds/fileServer/data/pr_day_example.nc4",
                                "https://example.org/thredds/fileServer/data/tas_day_example.nc4"])
        self.assertEqual(helper.filter_urls(urls, variables=["tas"], frequencies=["daily"]), urls[1:])

    def test_server_scan_and_ncml_definitions_are_reported(self):
        xml = b'''<catalog><datasetScan path="data"/>
          <dataset urlPath="data/combined.ncml"/></catalog>'''
        errors = StringIO()
        with patch.object(helper, "urlopen", return_value=Response(xml)), patch.object(helper.sys, "stderr", errors):
            self.assertEqual(helper.catalog_urls("https://example.org/thredds/catalog.xml"), [])
        self.assertIn("generated client catalog.xml", errors.getvalue())
        self.assertIn("NcML", errors.getvalue())

    def test_html_and_malformed_xml_get_actionable_catalog_errors(self):
        for body in (b"<!DOCTYPE html><html><body>Catalog</body></html>", b"<html><br>", b"not xml"):
            with self.subTest(body=body), patch.object(helper, "urlopen", return_value=Response(body)):
                with self.assertRaisesRegex(ValueError, "catalog.xml"):
                    helper.catalog_urls("https://example.org/thredds/catalog/data/catalog.xml")
        with patch.object(helper, "urlopen") as request:
            with self.assertRaisesRegex(ValueError, "catalog.xml"):
                helper.catalog_urls("https://example.org/thredds/catalog/data/catalog.html")
            request.assert_not_called()

    def test_catalog_rejects_entity_declarations(self):
        xml = b'<!DOCTYPE catalog [<!ENTITY name "expanded">]><catalog name="&name;"/>'
        with patch.object(helper, "urlopen", return_value=Response(xml)):
            with self.assertRaisesRegex(ValueError, "DTD or entity declarations"):
                helper.catalog_urls("https://example.org/thredds/catalog.xml")

    def test_external_child_catalog_is_warned_and_skipped(self):
        xml = b'''<catalog xmlns:xlink="http://www.w3.org/1999/xlink">
          <dataset urlPath="data/file.nc"/>
          <catalogRef xlink:href="https://other.example/catalog.xml"/></catalog>'''
        errors = StringIO()
        with patch.object(helper, "urlopen", return_value=Response(xml)) as request, patch.object(helper.sys, "stderr", errors):
            self.assertEqual(helper.catalog_urls("https://example.org/thredds/catalog.xml", True),
                             ["https://example.org/thredds/fileServer/data/file.nc"])
            self.assertEqual(request.call_count, 1)
        self.assertIn("skipping child catalog on another server", errors.getvalue())

    def test_catalog_retries_and_sets_a_user_agent(self):
        with patch.object(helper, "urlopen", side_effect=[OSError("timeout"), Response(b"<catalog/>")]) as request:
            self.assertEqual(helper.catalog_urls("https://example.org/thredds/catalog.xml"), [])
        self.assertEqual(request.call_count, 2)
        self.assertEqual(request.call_args.args[0].get_header("User-agent"), helper.USER_AGENT)
        self.sleep.assert_called_once_with(1)

    def test_retry_resumes_an_incomplete_transfer_from_new_offset(self):
        url = "https://example.org/data/file.nc"
        with tempfile.TemporaryDirectory() as directory:
            replies = [Response(b"abc", headers={"Content-Length": "6"}),
                       Response(b"def", 206, {"Content-Range": "bytes 3-5/6"})]
            with patch.object(helper, "urlopen", side_effect=replies) as request:
                helper.download_file(url, directory)
            self.assertEqual(request.call_args_list[0].args[0].get_header("Range"), None)
            self.assertEqual(request.call_args_list[1].args[0].get_header("Range"), "bytes=3-")
            self.assertEqual(helper.local_path(url, directory).read_bytes(), b"abcdef")
        self.sleep.assert_called_once_with(1)

    def test_download_retries_5xx_but_not_permanent_4xx(self):
        url = "https://example.org/data/file.nc"
        with tempfile.TemporaryDirectory() as directory:
            error = HTTPError(url, 503, "Unavailable", {}, BytesIO())
            with patch.object(helper, "urlopen", side_effect=[error, Response(b"ok", headers={"Content-Length": "2"})]) as request:
                helper.download_file(url, directory)
            self.assertEqual(request.call_count, 2)
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(helper, "urlopen", side_effect=HTTPError(url, 404, "Missing", {}, BytesIO())) as request:
                with self.assertRaises(HTTPError):
                    helper.download_file(url, directory)
            self.assertEqual(request.call_count, 1)

    def test_download_stops_after_three_failed_attempts(self):
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(helper, "urlopen", side_effect=OSError("timeout")) as request:
                with self.assertRaisesRegex(OSError, "timeout"):
                    helper.download_file("https://example.org/data/file.nc", directory)
            self.assertEqual(request.call_count, 3)
        self.assertEqual([call.args[0] for call in self.sleep.call_args_list], [1, 2])

    def test_416_finalizes_a_complete_partial_but_retains_mismatches(self):
        url = "https://example.org/data/file.nc"
        for total in (6, 10):
            with self.subTest(total=total), tempfile.TemporaryDirectory() as directory:
                destination = helper.local_path(url, directory)
                destination.parent.mkdir(parents=True, exist_ok=True)
                partial = destination.with_name("file.nc.part")
                partial.write_bytes(b"abcdef")
                error = HTTPError(url, 416, "Range", {"Content-Range": f"bytes */{total}"}, BytesIO())
                with patch.object(helper, "urlopen", side_effect=error) as request:
                    if total == 6:
                        helper.download_file(url, directory)
                        self.assertEqual(destination.read_bytes(), b"abcdef")
                        self.assertFalse(partial.exists())
                    else:
                        with self.assertRaisesRegex(ValueError, "resume position"):
                            helper.download_file(url, directory)
                        self.assertEqual(partial.read_bytes(), b"abcdef")
                        self.assertFalse(destination.exists())
                self.assertEqual(request.call_count, 1)

    def test_progress_includes_initial_size_and_periodic_byte_counts(self):
        output = StringIO()
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(helper, "urlopen", return_value=Response(b"abcdef", headers={"Content-Length": "6"})), \
                 patch.object(helper, "CHUNK_SIZE", 3), \
                 patch.object(helper.time, "monotonic", side_effect=range(0, 100, 6)), \
                 patch.object(helper.sys, "stdout", output):
                helper.download_file("https://example.org/data/file.nc", directory)
        self.assertIn("0 / 6 bytes (0.0%)", output.getvalue())
        self.assertIn("3 / 6 bytes (50.0%)", output.getvalue())
        self.assertIn("6 / 6 bytes (100.0%)", output.getvalue())

    def test_incomplete_read_preserves_received_bytes_for_retry(self):
        class BrokenResponse(Response):
            def read(self, size=-1):
                raise IncompleteRead(b"abc", 6)

        url = "https://example.org/data/file.nc"
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(helper, "urlopen", side_effect=[
                BrokenResponse(b"", headers={"Content-Length": "6"}),
                Response(b"def", 206, {"Content-Range": "bytes 3-5/6"}),
            ]) as request:
                helper.download_file(url, directory)
            self.assertEqual(request.call_args.args[0].get_header("Range"), "bytes=3-")
            self.assertEqual(helper.local_path(url, directory).read_bytes(), b"abcdef")

    def test_unknown_size_download_still_reports_bytes(self):
        output = StringIO()
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(helper, "urlopen", return_value=Response(b"abc")), \
                 patch.object(helper.sys, "stdout", output):
                helper.download_file("https://example.org/data/file.nc", directory)
        self.assertIn("3 bytes downloaded (total size unknown)", output.getvalue())

    def test_empty_catalog_and_filter_mismatch_have_distinct_errors(self):
        url = "https://example.org/thredds/catalog.xml"
        for available, message in [([], "No original NetCDF files"),
                                   (["https://example.org/data/pr_day_example.nc"], "matched the filename filters")]:
            errors = StringIO()
            with patch.object(helper.sys, "argv", ["helper", "catalog", url, "--variable", "tas"]), \
                 patch.object(helper, "catalog_urls", return_value=available), \
                 patch.object(helper.sys, "stderr", errors):
                self.assertEqual(helper.main(), 1)
            self.assertIn(message, errors.getvalue())

    def test_manifest_ignores_blank_and_comment_lines(self):
        with tempfile.TemporaryDirectory() as directory:
            manifest = Path(directory) / "urls.txt"
            manifest.write_text("# My selection\n\n  # Another comment\n https://example.org/file.nc \n", encoding="utf-8")
            with patch.object(helper.sys, "argv", ["helper", "download", str(manifest)]), \
                 patch.object(helper, "download_file") as download:
                self.assertEqual(helper.main(), 0)
            download.assert_called_once_with("https://example.org/file.nc", ".")

    def test_keyboard_interrupt_returns_a_resume_message_without_traceback(self):
        errors = StringIO()
        with patch.object(helper.sys, "argv", ["helper", "catalog", "https://example.org/thredds/catalog.xml"]), \
             patch.object(helper, "catalog_urls", side_effect=KeyboardInterrupt), \
             patch.object(helper.sys, "stderr", errors):
            self.assertEqual(helper.main(), 130)
        self.assertIn("Interrupted; rerun to resume", errors.getvalue())
        self.assertNotIn("Traceback", errors.getvalue())

    def test_prism_monthly_filename_checks_are_case_insensitive(self):
        fields = helper.filename_fields("https://example.org/BC_PPT_MONTHLY_CAI_timeseries_19500101_20071231.nc")
        self.assertEqual(fields["variable"], {"pr"})
        self.assertEqual(fields["frequency"], {"mon"})

    def test_cmip_filters_use_exact_values_and_combine_fields(self):
        prefix = "https://example.org/thredds/fileServer/data/mbcn/"
        def url(variable="pr", model="ACCESS-CM2", ssp="ssp245", run="r1i1p1f1"):
            return prefix + f"{variable}_day_MBCn+PCIC-Blend_{model}_historical+{ssp}_{run}_gn_19500101-21001231.nc"
        matching = [url(), url(run="r2i1p1f1")]
        urls = matching + [url(variable="tasmax"), url(model="ACCESS-CM2-extra"), url(ssp="ssp2450")]
        self.assertEqual(helper.filter_urls(urls, ssps=["SSP245"], variables=["pr"],
                                           models=["access-cm2"], frequencies=["daily"]), matching)
        self.assertEqual(helper.filter_urls(urls), urls)

    def test_repeated_values_are_alternatives_and_multi_variable_files_match(self):
        urls = [f"https://example.org/data/{variable}_day_MBCn+Blend_Model_historical+{ssp}_r1i1p1f1_gn_19500101-21001231.nc"
                for variable, ssp in [("pr", "ssp126"), ("tasmax", "ssp245"),
                                      ("pr+tasmax+tasmin", "ssp245"), ("tasmin", "ssp585")]]
        self.assertEqual(helper.filter_urls(urls, ssps=["ssp126", "ssp245"],
                                           variables=["pr", "tasmax"]), urls[:3])
        self.assertEqual(helper.filter_urls(urls, variables=["tas"]), [])

    def test_frequencies_distinguish_time_series_from_climatologies(self):
        prefix = "https://example.org/data/"
        annual = prefix + "pr_ann_Product_200001-201012.nc"
        annual_clim = prefix + "pr_aClimMean_PRISM_historical_19710101-20001231.nc"
        monthly = prefix + "bc_ppt_monthly_CAI_timeseries_19500101_20071231.nc"
        monthly_clim = prefix + "pr_monClim_Canada_mosaic_30arcsec_198101-201012.nc"
        seasonal_clim = prefix + "tas_seasClim_Canada_mosaic_30arcsec_198101-201012.nc"
        urls = [annual, annual_clim, monthly, monthly_clim, seasonal_clim]
        for frequency, expected in [("annual", annual), ("annClim", annual_clim),
                                    ("monthly", monthly), ("mClimMean", monthly_clim),
                                    ("seasClim", seasonal_clim)]:
            with self.subTest(frequency=frequency):
                self.assertEqual(helper.filter_urls(urls, frequencies=[frequency]), [expected])
        self.assertEqual(helper.filter_urls(urls, frequencies=["annual", "annClim"]), urls[:2])
        self.assertEqual(helper.filter_urls(urls, variables=["pr"], models=["PRISM"],
                                           frequencies=["monthly"]), [monthly])
        with self.assertRaisesRegex(ValueError, "Unknown frequency"):
            helper.filter_urls(urls, frequencies=["monthy"])

    def test_missing_filename_fields_do_not_pass_requested_filters(self):
        urls = ["https://example.org/data/unknown.nc"]
        for kwargs in [{"ssps": ["ssp245"]}, {"variables": ["pr"]},
                       {"models": ["ACCESS-CM2"]}, {"frequencies": ["annual"]}]:
            self.assertEqual(helper.filter_urls(urls, **kwargs), [])

    def test_catalog_command_writes_only_matching_urls(self):
        urls = [f"https://example.org/data/pr_day_MBCn+Blend_ACCESS-CM2_historical+{ssp}_r1i1p1f1_gn_19500101-21001231.nc"
                for ssp in ("ssp126", "ssp245")]
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "urls.txt"
            argv = ["download-thredds.py", "catalog", "https://example.org/thredds/catalog/catalog.xml",
                    "--ssp", "ssp245", "--variable", "pr", "--model", "ACCESS-CM2",
                    "--frequency", "day", "--output", str(output)]
            with patch.object(helper, "catalog_urls", return_value=urls), patch.object(helper.sys, "argv", argv):
                self.assertEqual(helper.main(), 0)
            self.assertEqual(output.read_text().splitlines(), urls[1:])

    def test_catalog_extracts_unique_netcdf_urls_and_decodes_xml_entities(self):
        xml = b'''<catalog xmlns="http://www.unidata.ucar.edu/namespaces/thredds/InvCatalog/v1.0">
          <dataset urlPath="data/mbcn/one+two.nc"/>
          <dataset urlPath="data/mbcn/one+two.nc"/>
          <dataset urlPath="data/mbcn/a&amp;b.nc"/>
          <dataset urlPath="data/mbcn/aggregate.ncml"/>
        </catalog>'''
        with patch.object(helper, "urlopen", return_value=Response(xml)):
            urls = helper.catalog_urls("https://example.org/pdp-next/thredds/catalog/data/mbcn/catalog.xml")
        self.assertEqual(urls, [
            "https://example.org/pdp-next/thredds/fileServer/data/mbcn/a%26b.nc",
            "https://example.org/pdp-next/thredds/fileServer/data/mbcn/one%2Btwo.nc",
        ])

    def test_nested_catalogs_are_optional_and_cycles_are_not_revisited(self):
        parent = b'''<catalog xmlns:xlink="http://www.w3.org/1999/xlink">
          <catalogRef xlink:href="child/catalog.xml"/>
        </catalog>'''
        child = b'''<catalog xmlns:xlink="http://www.w3.org/1999/xlink">
          <catalogRef xlink:href="../catalog.xml"/>
          <dataset urlPath="data/mbcn/child/file.nc"/>
        </catalog>'''
        root = "https://example.org/pdp-next/thredds/catalog/data/mbcn/catalog.xml"
        with patch.object(helper, "urlopen", return_value=Response(parent)) as request:
            self.assertEqual(helper.catalog_urls(root), [])
            self.assertEqual(request.call_count, 1)
        with patch.object(helper, "urlopen", side_effect=[Response(parent), Response(child)]) as request:
            self.assertEqual(helper.catalog_urls(root, recursive=True), [
                "https://example.org/pdp-next/thredds/fileServer/data/mbcn/child/file.nc",
            ])
            self.assertEqual(request.call_count, 2)

    def test_download_finishes_atomically_and_skips_completed_files(self):
        url = "https://example.org/thredds/fileServer/data/file.nc"
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(helper, "urlopen", return_value=Response(b"abcdef", headers={"Content-Length": "6"})) as request:
                helper.download_file(url, directory)
                helper.download_file(url, directory)
                self.assertEqual(request.call_count, 1)
            destination = helper.local_path(url, directory)
            self.assertEqual(destination.read_bytes(), b"abcdef")
            self.assertFalse(destination.with_name("file.nc.part").exists())

    def test_resumes_with_range_and_restarts_when_server_ignores_range(self):
        url = "https://example.org/thredds/fileServer/data/file.nc"
        for status, body, headers in [
            (206, b"cdef", {"Content-Range": "bytes 2-5/6"}),
            (200, b"abcdef", {"Content-Length": "6"}),
        ]:
            with self.subTest(status=status), tempfile.TemporaryDirectory() as directory:
                destination = helper.local_path(url, directory)
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.with_name("file.nc.part").write_bytes(b"ab")
                with patch.object(helper, "urlopen", return_value=Response(body, status, headers)) as request:
                    helper.download_file(url, directory)
                    self.assertEqual(request.call_args.args[0].get_header("Range"), "bytes=2-")
                self.assertEqual(destination.read_bytes(), b"abcdef")

    def test_incomplete_transfer_keeps_partial_and_does_not_mark_complete(self):
        url = "https://example.org/thredds/fileServer/data/file.nc"
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(helper, "urlopen", return_value=Response(b"abc", headers={"Content-Length": "6"})):
                with self.assertRaisesRegex(helper.IncompleteTransferError, "Incomplete transfer"):
                    helper.download_file(url, directory, attempts=1)
            destination = helper.local_path(url, directory)
            self.assertFalse(destination.exists())
            self.assertEqual(destination.with_name("file.nc.part").read_bytes(), b"abc")

    def test_rejects_invalid_ranges_without_overwriting_partial(self):
        url = "https://example.org/data/file.nc"
        with tempfile.TemporaryDirectory() as directory:
            destination = helper.local_path(url, directory)
            destination.parent.mkdir(parents=True, exist_ok=True)
            partial = destination.with_name("file.nc.part")
            partial.write_bytes(b"ab")
            with patch.object(helper, "urlopen", return_value=Response(b"abcdef", 206, {"Content-Range": "bytes 0-5/6"})):
                with self.assertRaisesRegex(ValueError, "Unexpected byte range"):
                    helper.download_file(url, directory)
            self.assertEqual(partial.read_bytes(), b"ab")

    def test_flat_paths_use_only_the_filename_and_avoid_windows_reserved_names(self):
        self.assertEqual(helper.local_path("https://example.org:8443/data/CON.nc", "downloads"),
                         Path("downloads/_CON.nc"))
        self.assertEqual(helper.local_path("http://127.0.0.1:4173/pdp-next/thredds/fileServer/data/canada_mosaic/tas_seasClim.nc", "downloads"),
                         Path("downloads/tas_seasClim.nc"))
        for url in ("file:///data/a.nc", "https://example.org/data/%2e%2e/a.nc"):
            with self.assertRaises(ValueError):
                helper.local_path(url, "downloads")

    def test_manifest_collisions_fail_before_any_download_starts(self):
        for names in [("file.nc", "file.nc"), ("file.nc", "FILE.nc"), ("file.nc", "file.nc.part")]:
            with self.subTest(names=names), tempfile.TemporaryDirectory() as directory:
                manifest = Path(directory) / "urls.txt"
                manifest.write_text(f"https://example.org/a/{names[0]}\nhttps://example.org/b/{names[1]}\n", encoding="utf-8")
                with patch.object(helper.sys, "argv", ["helper", "download", str(manifest)]), \
                     patch.object(helper, "download_file") as download, \
                     patch.object(helper.sys, "stderr", StringIO()) as errors:
                    self.assertEqual(helper.main(), 1)
                    self.assertIn("Filename collision", errors.getvalue())
                    download.assert_not_called()

    def test_duplicate_manifest_urls_are_downloaded_once(self):
        with tempfile.TemporaryDirectory() as directory:
            manifest = Path(directory) / "urls.txt"
            manifest.write_text("https://example.org/file.nc\nhttps://example.org/file.nc\n", encoding="utf-8")
            with patch.object(helper.sys, "argv", ["helper", "download", str(manifest)]), \
                 patch.object(helper, "download_file") as download:
                self.assertEqual(helper.main(), 0)
                download.assert_called_once_with("https://example.org/file.nc", ".")


if __name__ == "__main__":
    unittest.main()
