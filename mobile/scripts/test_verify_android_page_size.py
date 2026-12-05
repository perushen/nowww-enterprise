import importlib.util
from pathlib import Path
import struct
import unittest
from unittest.mock import patch
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location("page_size", Path(__file__).with_name("verify-android-page-size.py"))
page_size = importlib.util.module_from_spec(spec)
spec.loader.exec_module(page_size)

def fixture(alignment=16384, offset=0, address=0, machine=183, segment=1):
    raw = bytearray(120)
    raw[:7] = b"\x7fELF\x02\x01\x01"
    struct.pack_into("<H", raw, 18, machine)
    struct.pack_into("<Q", raw, 32, 64)
    struct.pack_into("<HH", raw, 54, 56, 1)
    struct.pack_into("<IIQQQQQQ", raw, 64, segment, 5, offset, address, 0, 0, 0, alignment)
    return raw

class LoadAlignmentTest(unittest.TestCase):
    def test_aligned_and_larger_supported_alignment(self):
        for alignment in [16384, 65536]:
            self.assertEqual(page_size.elf_load_alignment(fixture(alignment), 183), alignment)

    def test_under_aligned_or_invalid_segment_refused(self):
        for alignment in [4096, 16385]:
            with self.assertRaisesRegex(ValueError, "incompatible"):
                page_size.elf_load_alignment(fixture(alignment), 183)
        with self.assertRaisesRegex(ValueError, "incompatible"):
            page_size.elf_load_alignment(fixture(offset=4096, address=8192), 183)

    def test_malformed_wrong_architecture_or_nonloadable_refused(self):
        for bad in [fixture()[:70], fixture(machine=62), fixture(segment=2)]:
            with self.assertRaises(ValueError):
                page_size.elf_load_alignment(bad, 183)

    def test_customer_only_manifest_permission_fails_before_package_content_check(self):
        tools = [
            SimpleNamespace(stdout=""),
            SimpleNamespace(stdout="package: name='co.za.nowww.app'"),
            SimpleNamespace(stdout="uses-permission: name='android.permission.ACCESS_BACKGROUND_LOCATION'"),
        ]
        with patch.object(page_size.subprocess, "run", side_effect=tools):
            with self.assertRaisesRegex(ValueError, "Customer-only APK"):
                page_size.verify_apk(Path("fixture.apk"), Path("."), False, customer_only=True)

if __name__ == "__main__":
    unittest.main()
