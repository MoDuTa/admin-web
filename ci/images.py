"""Build all targets once and inspect the same image IDs that we export."""

import json
import os
import re
import signal
import subprocess
import tempfile
import time
import uuid
from contextlib import contextmanager
from http.client import HTTPConnection, HTTPException
from pathlib import Path

import oci
from oci import require
from project import TARGETS


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


@contextmanager
def container(image, *options, network="none", command=()):
    cid = docker("create", "--platform", oci.PLATFORM, "--network", network, *options, image, *command)
    try:
        yield cid
    finally:
        docker("rm", "-f", "-v", cid)


def inventory():
    require(Path("package-lock.json").is_file(), "missing lockfile")


def build_args(name):
    return []


def smoke(name, image, cfg):
    require(
        cfg["User"] == "node"
        and cfg["Cmd"] == ["node", "server.js"]
        and "3000/tcp" in cfg["ExposedPorts"],
        "standalone runtime changed",
    )
    with container(image, "-p", "127.0.0.1::3000", network="bridge") as cid:
        docker("start", cid)
        try:
            endpoint = docker("port", cid, "3000/tcp")
            require(re.fullmatch(r"127\.0\.0\.1:\d+", endpoint), "expected loopback only")
            for _ in range(30):
                conn = HTTPConnection(endpoint, timeout=3)
                try:
                    conn.request("GET", "/")
                    if conn.getresponse().status == 200:
                        print("GET / returned HTTP 200")
                        return
                except (HTTPException, OSError):
                    pass
                finally:
                    conn.close()
                time.sleep(2)
            raise RuntimeError("GET / did not return HTTP 200")
        except Exception:
            subprocess.run(["docker", "logs", "--tail", "40", cid], check=False)
            raise


def build(name, sha, layout):
    tag = f"moduta-check-{uuid.uuid4().hex}/{name}:{sha}"
    try:
        subprocess.run(
            [
                "docker",
                "build",
                "--platform",
                oci.PLATFORM,
                "--label",
                f"{oci.REV}={sha}",
                "--label",
                f"{oci.TARGET}={name}",
                *build_args(name),
                "-t",
                tag,
                ".",
            ],
            check=True,
        )
        [image] = json.loads(docker("image", "inspect", tag))
        require(image["Os"] == "linux" and image["Architecture"] == "amd64", "wrong platform")
        smoke(name, image["Id"], image["Config"])
        with tempfile.TemporaryDirectory() as folder:
            archive = Path(folder, "image.tar")
            docker("image", "save", "-o", str(archive), image["Id"])
            desc = oci.export_image(archive, layout, name, sha, image["Id"])
        print(f"PASS {name} {sha} {oci.PLATFORM} {desc['digest']}", flush=True)
        return desc
    finally:
        subprocess.run(["docker", "image", "rm", tag], check=False, stdout=subprocess.DEVNULL)


def main():
    sha = os.environ["GITHUB_SHA"]
    require(re.fullmatch("[0-9a-f]{40}", sha), "full commit SHA required")
    if os.environ.get("GITHUB_ACTIONS") == "true":
        head = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
        require(head == sha, "checkout SHA mismatch")
    inventory()
    selected = {}
    if os.environ.get("PREPARE_ECR") == "true":
        from ecr import plan

        job = plan()
        require(
            os.environ["PRODUCER_ATTEMPT"] == os.environ["GITHUB_RUN_ATTEMPT"],
            "producer did not validate this attempt",
        )
        selected = job.targets
        bundle = Path(os.environ["RUNNER_TEMP"], "verified-oci")
        bundle.mkdir()
    descriptors = []
    # An unapproved target is still tested, but never included in the transfer.
    for name in TARGETS:
        with tempfile.TemporaryDirectory() as tmp:
            root = bundle if name in selected else Path(tmp)
            desc = build(name, sha, root)
            if name in selected:
                descriptors.append(desc)
            else:
                oci.verify(root, oci.seal(root, [desc]), [name], sha)
    if selected:
        index = oci.seal(bundle, descriptors, job.binding)
        oci.verify(bundle, index, selected, sha, job.binding)
        with open(os.environ["GITHUB_OUTPUT"], "a") as output:
            print(f"index={index}", file=output)


if __name__ == "__main__":

    def stop(*_):
        raise SystemExit(1)

    signal.signal(signal.SIGTERM, stop)
    main()
