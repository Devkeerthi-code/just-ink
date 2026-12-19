"""Agent self-checks: python -m unittest -v (from print-agent/)."""
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import agent

JOB = {"orderId": "JIK-ABC", "mode": "USB", "settings": {"paperSize": "Letter", "sides": "DOUBLE", "colorMode": "BW", "copies": 3}, "printer": {}}


class FakeApi:
    def __init__(self, statuses=None, fail_download=False):
        self.statuses = statuses or {}
        self.fail_download = fail_download
        self.posts = []

    def call(self, method, path, body=None, raw=False):
        if raw:
            if self.fail_download:
                raise OSError("connection reset")
            return b"%PDF-1.7 test"
        self.posts.append((path, body))
        return {"status": "ok"}

    def status(self, order_id):
        return self.statuses.get(order_id)


class AgentTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        agent.SPOOL = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_rule_9_download_failure_is_reported(self):
        api = FakeApi(fail_download=True)
        agent.process_job(api, JOB)
        self.assertEqual(api.posts[-1][1]["status"], "FAILED")
        self.assertIn("connection reset", api.posts[-1][1]["reason"])

    def test_rule_9_print_failure_is_reported_and_spool_wiped(self):
        api = FakeApi()
        with mock.patch.object(agent, "print_usb", side_effect=RuntimeError("printer offline")):
            agent.process_job(api, JOB)
        self.assertEqual(api.posts[-1][1]["status"], "FAILED")
        self.assertEqual(list(agent.SPOOL.iterdir()), [])

    def test_rule_10_sent_job_stays_spooled_until_finished(self):
        api = FakeApi(statuses={"JIK-ABC": "PRINTING"})
        with mock.patch.object(agent, "print_usb"):
            agent.process_job(api, JOB)
        self.assertEqual(api.posts[-1][1]["status"], "SENT")
        agent.reconcile(api)
        self.assertTrue((agent.SPOOL / "JIK-ABC.pdf").exists())
        api.statuses["JIK-ABC"] = "COMPLETED"
        agent.reconcile(api)
        self.assertFalse((agent.SPOOL / "JIK-ABC.pdf").exists())

    def test_rule_10_startup_wipes_finished_expired_and_unknown(self):
        for name in ["JIK-DONE", "JIK-OLD", "JIK-GONE", "JIK-LIVE", "stray"]:
            (agent.SPOOL / f"{name}.pdf").write_bytes(b"x" * 100)
        agent.reconcile(FakeApi(statuses={"JIK-DONE": "COMPLETED", "JIK-OLD": "EXPIRED", "JIK-LIVE": "PRINTING"}))
        self.assertEqual([p.name for p in agent.SPOOL.iterdir()], ["JIK-LIVE.pdf"])

    def test_rule_11_sumatra_gets_duplex_colour_copies_and_paper(self):
        args = agent.sumatra_args("Sumatra.exe", "Shop HP", JOB["settings"], "f.pdf")
        self.assertEqual(args, ["Sumatra.exe", "-print-to", "Shop HP", "-print-settings", "duplexlong,monochrome,3x,paper=letter", "-silent", "f.pdf"])
        colour = {**JOB["settings"], "sides": "SINGLE", "colorMode": "COLOR", "paperSize": "A3", "copies": 1}
        self.assertIn("simplex,color,1x,paper=A3", agent.sumatra_args("S", "", colour, "f.pdf"))
        self.assertIn("-print-to-default", agent.sumatra_args("S", "", colour, "f.pdf"))

    def test_wifi_refuses_non_lan_targets(self):
        for ip in ["8.8.8.8", "127.0.0.1", "", "printer.local"]:
            with self.assertRaises(RuntimeError):
                agent.print_wifi({"printer": {"ip": ip, "port": 9100}}, b"")
        self.assertTrue(agent.is_private_lan("192.168.1.20"))

    def test_shred_overwrites_then_deletes(self):
        p = agent.SPOOL / "x.pdf"
        p.write_bytes(b"secret" * 10)
        agent.shred(p)
        self.assertFalse(p.exists())
        agent.shred(p)  # already gone is fine


if __name__ == "__main__":
    unittest.main()
