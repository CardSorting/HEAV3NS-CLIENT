"""Read-only KOG KOM V.0.3 archive indexer and extractor (case-insensitive flat namespace)."""
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
import hashlib
import pathlib
import struct
import xml.etree.ElementTree as ET
import zlib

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
    """Case-insensitive flat resource table across all *.kom archives in one or more client/data directories.

    When multiple directories are supplied, later directories overlay earlier ones while preserving
    all entries unique to earlier archives. Encrypted (Algorithm != 0) entries are skipped so
    Algorithm 0 resources are never shadowed by unreadable script blobs.
    """

    def __init__(self, kom_dir: pathlib.Path | Sequence[pathlib.Path]) -> None:
        if isinstance(kom_dir, (str, pathlib.Path)):
            self.kom_dirs: tuple[pathlib.Path, ...] = (pathlib.Path(kom_dir),)
        else:
            self.kom_dirs = tuple(pathlib.Path(d) for d in kom_dir)
        self.kom_dir = self.kom_dirs[0]
        self.entries: dict[str, KomEntry] = {}
        self.archive_count = 0
        self._scan()

    def _scan(self) -> None:
        for d in self.kom_dirs:
            if not d.exists():
                continue
            for kp in sorted(d.glob("*.kom")):
                with kp.open("rb") as f:
                    head = f.read(72)
                    if len(head) < 72 or not head.startswith(KOM_MAGIC_PREFIX):
                        continue
                    xml_len = struct.unpack_from("<I", head, 68)[0]
                    xml_bytes = f.read(xml_len)
                    if not xml_bytes.startswith(b"<?xml"):
                        continue
                    root = ET.fromstring(xml_bytes.rstrip(b"\x00"))
                    off = 72 + xml_len
                    for el in root:
                        csz = int(el.attrib["CompressedSize"])
                        sz = int(el.attrib["Size"])
                        alg = int(el.attrib.get("Algorithm", "0"))
                        nm = el.attrib["Name"]
                        if alg == 0:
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
