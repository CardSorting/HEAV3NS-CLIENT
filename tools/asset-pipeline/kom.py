"""Read-only KOG KOM V.0.3 archive indexer and extractor (case-insensitive flat namespace)."""
from __future__ import annotations

import hashlib
import pathlib
import struct
import xml.etree.ElementTree as ET
import zlib
from dataclasses import dataclass

KOM_MAGIC_PREFIX = b"KOG GC TEAM MASSFILE V.0.3."


@dataclass(frozen=True)
class KomEntry:
    kom_path: pathlib.Path
    name: str
    offset: int
    size: int
    compressed_size: int
    algorithm: int


class KomIndex:
    """Case-insensitive flat resource table across all *.kom archives in a client/data directory."""

    def __init__(self, kom_dir: pathlib.Path) -> None:
        self.kom_dir = pathlib.Path(kom_dir)
        self.entries: dict[str, KomEntry] = {}
        self.archive_count = 0
        self._scan()

    def _scan(self) -> None:
        for kp in sorted(self.kom_dir.glob("*.kom")):
            with kp.open("rb") as f:
                head = f.read(4096)
                if not head.startswith(KOM_MAGIC_PREFIX):
                    continue
                xml_pos = head.find(b"<?xml")
                if xml_pos < 4:
                    raise ValueError(f"Missing XML manifest in {kp}")
                xml_len = struct.unpack_from("<I", head, xml_pos - 4)[0]
                f.seek(xml_pos)
                root = ET.fromstring(f.read(xml_len))
                off = xml_pos + xml_len
                for el in root:
                    csz = int(el.attrib["CompressedSize"])
                    sz = int(el.attrib["Size"])
                    alg = int(el.attrib.get("Algorithm", "0"))
                    nm = el.attrib["Name"]
                    self.entries[nm.lower()] = KomEntry(
                        kom_path=kp,
                        name=nm,
                        offset=off,
                        size=sz,
                        compressed_size=csz,
                        algorithm=alg,
                    )
                    off += csz
            self.archive_count += 1

    def get_entry(self, name: str) -> KomEntry | None:
        return self.entries.get(name.lower())

    def read_bytes(self, name: str) -> bytes | None:
        ent = self.get_entry(name)
        if ent is None:
            return None
        if ent.algorithm != 0:
            raise ValueError(f"Unsupported KOM algorithm {ent.algorithm} for {ent.name}")
        with ent.kom_path.open("rb") as f:
            f.seek(ent.offset)
            raw = zlib.decompress(f.read(ent.compressed_size))
        if len(raw) != ent.size:
            raise ValueError(f"Decompressed size mismatch for {ent.name}: {len(raw)} != {ent.size}")
        return raw

    def entry_sha256(self, name: str) -> str | None:
        raw = self.read_bytes(name)
        return hashlib.sha256(raw).hexdigest() if raw is not None else None
