import importlib.util
import io
from pathlib import Path
import struct
import unittest
from unittest.mock import patch
from zipfile import ZipFile

spec = importlib.util.spec_from_file_location("split_check", Path(__file__).with_name("verify-play-splits.py"))
check = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check)

def elf(alignment=16384):
    data = bytearray(120)
    data[:7] = b"\x7fELF\x02\x01\x01"
    struct.pack_into("<H", data, 18, 62)
    struct.pack_into("<Q", data, 32, 64)
    struct.pack_into("<HH", data, 54, 56, 1)
    struct.pack_into("<IIQQQQQQ", data, 64, 1, 5, 0, 0, 0, 0, 0, alignment)
    return data

def archive(abi="x86_64", alignment=16384):
    stream = io.BytesIO()
    with ZipFile(stream, "w") as z:
        z.writestr(f"lib/{abi}/libnowww.so", elf(alignment))
    return ZipFile(stream)

class Folder:
    def glob(self, pattern):
        return [Path("base.apk"), Path("native.apk")]

class SplitTests(unittest.TestCase):
    def test_native_leaf(self):
        with archive() as apk:
            self.assertEqual(check.inspect_archive(apk), [16384])

    def test_bad_abi_and_4k_leaf(self):
        for abi, alignment in [("arm64-v8a", 16384), ("x86_64", 4096)]:
            with self.subTest(abi=abi, alignment=alignment), archive(abi, alignment) as apk:
                with self.assertRaises(ValueError):
                    check.inspect_archive(apk)

    def test_requires_exact_signer_per_split_and_zipalign(self):
        pin = "ab" * 32
        calls = []
        def good(tool, *args):
            calls.append((tool.name, args))
            if tool.name == "apksigner":
                return f"Signer #1 certificate SHA-256 digest: {pin}\n"
            if tool.name == "aapt":
                return "package: name='co.za.nowww.app'" + (
                    " split='config.x86_64'" if args[-1] == "native.apk" else ""
                )
            return ""
        with patch.object(check, "ZipFile", side_effect=lambda name: archive()):
            self.assertEqual(check.prove_splits(Folder(), Path("tools"), pin, good), (2, 2, 16384))
        self.assertEqual(sum(name == "zipalign" and args[:4] == ("-c", "-P", "16", "4")
                             for name, args in calls), 2)
        with self.assertRaisesRegex(ValueError, "disposable test certificate"):
            check.prove_splits(Folder(), Path("tools"), "01"*32, good)

if __name__ == "__main__":
    unittest.main()
