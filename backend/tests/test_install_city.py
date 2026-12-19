from hashlib import sha256
from zipfile import ZipFile

import pytest

from app import install_city


def test_rejects_unverified_and_incomplete_archives(tmp_path, monkeypatch):
    archive = tmp_path / "sample.zip"
    target = tmp_path / "city"
    with ZipFile(archive, "w") as bundle:
        bundle.writestr("active.json", '{"revision":"incomplete"}')
    with pytest.raises(ValueError, match="Untrusted"):
        install_city.install(archive, target)
    monkeypatch.setattr(install_city, "DIGEST", sha256(archive.read_bytes()).hexdigest())
    with pytest.raises(FileNotFoundError):
        install_city.install(archive, target)
    assert not target.exists()
