"""Download only the nine credited LOD1 meshes. No source photography."""
import hashlib
import shutil
import sys
import urllib.request
from pathlib import Path
from source import scans

BASE="https://huggingface.co/datasets/digitalrealitylab/HSRD-100/resolve/30afa4d7d40a2096bd9394c1d62a27002928a381"
CHECKSUMS={
    "0015_023":"bf11d248945efb31e523ad1bee07c0bdf4fa9d0fc81217a288a7ee96ddfdd8bb",
    "0023_042":"cd132c0289013ef09ecbad1e72372af4c02574b15ba429be5cf30e3777d780e4",
    "0027_053":"69888e25b87b306edc76ec29924d0df22c0dbab8b849564ed705919005deeded",
    "0028_058":"c8819682a3bc34b35250e0b336d0f6fd5aa1fd022ecb565b281b71868a77a7d3",
    "0040_037":"7bc87b6938691a0bf537b867429b8279cc5c2090a2cb3632ef587d203b26aa8c",
    "0042_011":"c35f75ce2faeb1703a611110e296bafd458e2c6bf6456472d11d57011e2ae8d4",
    "0081_020":"c587c11ab2f734ab01757070cc005b506533316b1f56bb36b4ca31b61526a37f",
    "0102_042":"10a68d4e54fd36b03af328f29988e70d96e7ef7581c40efe3696e0dfc4a86475",
    "0161_006":"a19a0f66a57f7225e5882ccdfa30dfd66358c7102b385c2e68061031760b73f6",
}

def checked(path,expected):
    with path.open("rb") as f:
        if hashlib.file_digest(f,"sha256").hexdigest()!=expected:
            raise ValueError(f"Unexpected scan archive {path}")

def download(folder,key):
    out=folder/(key+"-lod1.zip")
    if out.exists():
        checked(out,CHECKSUMS[key])
        return
    person,pose=key.split("_")
    name=f"HSR{person}-Body-{pose}"
    url=f"{BASE}/data/HSR{person}/{name}/scans/{name}-Scan-LOD1.zip"
    tmp=out.with_suffix(".part")
    with urllib.request.urlopen(url,timeout=180) as response, tmp.open("wb") as f:
        shutil.copyfileobj(response,f)
    checked(tmp,CHECKSUMS[key])
    tmp.rename(out)

if __name__=="__main__":
    folder=Path(sys.argv[1])
    folder.mkdir(parents=True,exist_ok=True)
    for key in scans:
        download(folder,key)
        print("Checked",key)
