"""Offline tests, no board needed:  python -m unittest test_offline -v"""
import unittest

from milenage import Milenage
from network import Network, TEST_K, TEST_OP, sqn_bytes, fingerprint, unseal, ProvisionError, DEMO_TRANSPORT_KEY, _aes_ecb
from login import decode_imsi
from sim_link import parse_r, SimError

h = bytes.fromhex
RAND1 = h("23553cbe9637a89d218ae64dae47bf35")


class TestSet1(unittest.TestCase):
    """3GPP TS 35.208 Test Set 1, same values the chip's Rust code passes."""

    def test_all_functions(self):
        m = Milenage(TEST_K, op=TEST_OP)
        self.assertEqual(m.opc, h("cd63cb71954a9f4e48a5994e37a02baf"))
        mac_a, mac_s = m.f1(RAND1, h("ff9bb4d0b607"), h("b9b9"))
        self.assertEqual(mac_a, h("4a9ffac354dfafb3"))
        self.assertEqual(mac_s, h("01cfaf9ec4e871e9"))
        res, ck, ik, ak = m.f2345(RAND1)
        self.assertEqual(res, h("a54211d5e3ba50bf"))
        self.assertEqual(ck, h("b40ba9a3c58b2a05bbf0d987b21bf8cb"))
        self.assertEqual(ik, h("f769bcd751044604127672711c6d3441"))
        self.assertEqual(ak, h("aa689c648370"))
        self.assertEqual(m.f5star(RAND1), h("451e8beca43b"))

    def test_opc_constructor(self):
        a = Milenage(TEST_K, op=TEST_OP)
        b = Milenage(TEST_K, opc=h("cd63cb71954a9f4e48a5994e37a02baf"))
        self.assertEqual(a.f2345(RAND1), b.f2345(RAND1))


class TestNetwork(unittest.TestCase):
    def test_matches_rust_gen_auth(self):
        # from: cargo run --example gen_auth -- 1   (host-tests, Rust Milenage)
        ch = Network().challenge(sqn=1, rand=RAND1)
        self.assertEqual(ch.autn, h("aa689c6483718000f48b60145beacf8e"))
        self.assertEqual(ch.apdu(), "0088008122" + "10" + RAND1.hex() + "10" + "aa689c6483718000f48b60145beacf8e")

    def test_sqn_counts_up(self):
        n = Network()
        self.assertEqual([n.challenge().sqn for _ in range(3)], [1, 2, 3])

    def test_resync_accepts_genuine_auts_and_rejects_forged(self):
        m = Milenage(TEST_K, op=TEST_OP)
        sqn_ms = sqn_bytes(42)
        auts = bytes(a ^ b for a, b in zip(sqn_ms, m.f5star(RAND1))) + m.f1(RAND1, sqn_ms, bytes(2))[1]
        n = Network()
        self.assertEqual(n.resync(RAND1, auts), 42)
        self.assertEqual(n.sqn, 42)
        forged = auts[:-1] + bytes([auts[-1] ^ 1])
        self.assertIsNone(Network().resync(RAND1, forged))


class TestParsing(unittest.TestCase):
    def test_parse_r(self):
        self.assertEqual(parse_r("R 9000"), (b"", 0x9000))
        self.assertEqual(parse_r("R 080910100000000010 9000"), (h("080910100000000010"), 0x9000))
        with self.assertRaises(SimError):
            parse_r("ERR bad hex")

    def test_decode_imsi(self):
        self.assertEqual(decode_imsi(h("080910100000000010")), "001010000000001")


class TestGlassBox(unittest.TestCase):
    def auth(self, **kw):
        a = dict(rand="00" * 16, autn="11" * 16, sqn=5, sw="9000", key_known=True, highest=None, res=None, auts=None)
        a.update(kw)
        return a

    def states(self, a):
        from glassbox import steps
        return [s["state"] for s in steps(a)]

    def test_idle(self):
        self.assertEqual(self.states(None), ["idle"] * 5)

    def test_login(self):
        self.assertEqual(self.states(self.auth(res="a5" * 8)), ["info", "info", "pass", "pass", "pass"])

    def test_replay(self):
        self.assertEqual(self.states(self.auth(auts="00" * 14, highest=5)), ["info", "info", "pass", "fail", "fail"])

    def test_fake(self):
        self.assertEqual(self.states(self.auth(sw="9862")), ["info", "info", "fail", "skip", "fail"])


if __name__ == "__main__":
    unittest.main()


class TestKeyLifecycle(unittest.TestCase):
    """Mirrors usim::tests::provision_lifecycle and keys.rs on the chip."""

    def test_fingerprint_is_kcv(self):
        fp = fingerprint(TEST_K)
        self.assertEqual(fp, _aes_ecb(TEST_K, bytes(16))[:3].hex())
        self.assertNotIn(fp, TEST_K.hex())
        self.assertEqual(DEMO_TRANSPORT_KEY, b"OpenSIM-demo-KT1")

    def test_unseal_and_login(self):
        ki = bytes((i * 37 + 5) & 0xFF for i in range(16))  # same key as the Rust test
        line = f"PROV KI_FP {fingerprint(ki)} SEALED {_aes_ecb(DEMO_TRANSPORT_KEY, ki).hex().upper()}"
        self.assertNotIn(ki.hex(), line.lower())
        self.assertEqual(unseal(line), ki)
        n = Network.from_provision(line)
        self.assertEqual((n.k_fp, n.sqn), (fingerprint(ki), 0))
        self.assertEqual(n.challenge().sqn, 1)

    def test_unseal_rejects_wrong_transport_key_and_bad_lines(self):
        ki = bytes(range(16))
        line = f"PROV KI_FP {fingerprint(ki)} SEALED {_aes_ecb(DEMO_TRANSPORT_KEY, ki).hex()}"
        with self.assertRaises(ProvisionError):
            unseal(line, transport_key=bytes(16))
        for bad in ("ERR trng stuck", "PROV KI_FP abc SEALED 00", "R 9000"):
            with self.assertRaises(ProvisionError):
                unseal(bad)



class TestWalkthrough(unittest.TestCase):
    """Every walkthrough scenario, end to end, against the simulated SIM (fake_sim.py)."""

    def setUp(self):
        from fake_sim import FakeLink
        from login import Demo
        from walkthrough import Walkthrough
        self.link = FakeLink()
        self.w = Walkthrough(Demo(self.link, Network()))

    def run_all(self, name):
        v = self.w.prepare(name)
        self.assertFalse(v["sent"])
        sent_before = [x["text"] for x in self.link.wire if x["dir"] == ">"]
        self.assertFalse(any(t.startswith("sim apdu 0088") for t in sent_before[-3:]) and name != "replay",
                         "the challenge must not reach the chip before the Delivery step")
        self.assertIsNone(v["result"])
        v = self.w.send()
        self.assertTrue(v["sent"])
        self.assertEqual(len(v["steps"]), 5 if name == "provision" else 7)
        return v

    def test_login(self):
        v = self.run_all("login")
        self.assertEqual(v["result"]["tone"], "ok")
        self.assertEqual([s["state"] for s in v["steps"][4:]], ["pass", "pass", "pass"])
        self.assertEqual(v["panels"]["device"]["status"], "Registered · Open SIM · LTE")
        self.assertEqual(v["steps"][0]["values"][0]["value"], "001 01 0000000001")

    def test_fake_stops_at_signature(self):
        v = self.run_all("fake")
        self.assertEqual(v["result"]["tone"], "blocked")
        self.assertEqual([s["state"] for s in v["steps"][4:]], ["block", "skip", "block"])
        self.assertTrue(v["panels"]["network"]["attacker"])

    def test_wrongkey_stops_at_signature(self):
        v = self.run_all("wrongkey")
        self.assertEqual(v["result"]["tone"], "blocked")
        self.assertEqual(v["steps"][4]["values"][1]["value"], "NO MATCH")

    def test_replay_stops_at_freshness(self):
        v = self.run_all("replay")  # records a genuine login first
        self.assertEqual(v["result"]["tone"], "blocked")
        self.assertEqual([s["state"] for s in v["steps"][4:]], ["pass", "block", "block"])
        self.assertIn("stale", v["steps"][5]["values"][1]["value"])

    def test_send_twice_does_not_resend(self):
        self.w.prepare("login")
        self.w.send()
        n = self.link.wire_n
        self.w.send()
        self.assertEqual(self.link.wire_n, n)

    def test_provision_then_login(self):
        v = self.run_all("provision")
        self.assertEqual(v["result"]["tone"], "ok")
        fp = v["panels"]["sim"]["fp"]
        self.assertNotEqual(fp, fingerprint(TEST_K))
        self.assertEqual(v["panels"]["sim"]["origin"], "made inside the chip")
        # nothing on the wire is the plain key: only PROV KI_FP <fp> SEALED <hex>
        self.assertTrue(any(x["text"].startswith("PROV KI_FP " + fp) for x in self.link.wire))
        v = self.run_all("login")
        self.assertEqual(v["result"]["tone"], "ok")

    def test_login_after_sim_counter_moved_ahead_resyncs(self):
        # another network session already used SQN up to 50 on this SIM
        other = Network(sqn=49)
        self.link.apdu(other.challenge().apdu())
        v = self.run_all("login")
        self.assertEqual(v["result"]["tone"], "ok")
        self.assertTrue(any(x["label"] == "Resync" for x in v["steps"][3]["values"]))


class TestStation(unittest.TestCase):
    """The provisioning bench, end to end, on the simulated SIM. No keys are ever saved."""

    def setUp(self):
        import tempfile
        from pathlib import Path
        from fake_sim import FakeLink
        from login import Demo
        from station import Station
        from walkthrough import Walkthrough
        self.dir = tempfile.TemporaryDirectory()
        self.path = Path(self.dir.name) / "subs.json"
        self.link = FakeLink()
        self.demo = Demo(self.link, Network())
        self.wt = Walkthrough(self.demo)
        self.st = Station(self.path)

    def tearDown(self):
        self.dir.cleanup()

    def issue(self):
        self.wt.prepare("provision")
        v = self.wt.send()
        self.st.after_issue(self.demo, self.demo.net.k_fp)
        return v

    def verify(self):
        self.st.start_verify(self.demo)
        for c in ("login", "fake", "replay", "wrongkey"):
            self.wt.prepare(c)
            self.st.record(c, self.wt.send()["result"]["tone"])
        return self.st.finish_verify(self.demo)

    def test_full_bench(self):
        from station import StationError
        v = self.st.detect(self.demo)
        self.assertEqual((v["stage"], v["sim"]["key"], v["sim"]["registered"]), (1, "test", False))
        with self.assertRaises(StationError):  # can't register the public test key
            self.st.register(self.demo, "Line 3 sensor")
        self.issue()
        self.assertEqual(self.st.view(self.demo)["stage"], 2)
        v = self.st.register(self.demo, "  Line 3   sensor ")
        self.assertEqual(v["stage"], 3)
        self.assertEqual(v["sim"]["imsi"], "001010000000002")  # written into the SIM
        self.assertEqual(v["sim"]["label"], "Line 3 sensor")
        v = self.verify()
        self.assertEqual(v["stage"], 4)
        self.assertEqual(v["rows"][0]["result"], "PASSED 4/4")
        # login + the replay's recorded login are accepted; fake, wrong key and replay refused
        self.assertEqual(v["rows"][0]["chip_counts"], "S OK 1 MAC 2 REPLAY 1")
        self.assertTrue(all(c["ok"] for c in v["verify"]["checks"]))
        # nothing secret on disk
        saved = self.path.read_text()
        self.assertNotIn("SEALED", saved)
        self.assertIn(v["sim"]["fp"], saved)

    def test_next_sim_gets_next_number_and_retire_wipes_key(self):
        self.st.detect(self.demo)
        self.issue()
        self.st.register(self.demo, "First")
        v = self.st.retire(self.demo, "001010000000002")
        self.assertEqual(v["sim"]["key"], "test")  # chip is back on the public test key
        self.assertEqual(v["rows"][0]["status"], "retired")
        self.issue()  # "the next card on the line"
        v = self.st.register(self.demo, "Second")
        self.assertEqual(v["sim"]["imsi"], "001010000000003")
        self.assertEqual([r["label"] for r in v["rows"]], ["Second", "First"])

    def test_verify_needs_registration_and_survives_reload(self):
        from station import Station, StationError
        self.st.detect(self.demo)
        self.issue()
        with self.assertRaises(StationError):
            self.st.start_verify(self.demo)
        self.st.register(self.demo, "Meter 7")
        self.verify()
        again = Station(self.path)  # the list survives a restart (without keys)
        self.assertEqual(again.rows[0]["label"], "Meter 7")
        self.assertEqual(again.rows[0]["result"], "PASSED 4/4")


class TestInstrument(unittest.TestCase):
    """Trace decoding, screen readback, certificates and unplug detection."""

    def test_decode(self):
        from trace import decode
        self.assertEqual(decode(">", "sim apdu 00A40004026F07"), "SELECT file 6F07 (IMSI)")
        self.assertIn("AUTHENTICATE", decode(">", "sim apdu 0088008122" + "00" * 34))
        self.assertIn("accepted", decode("<", "R DB08A5 9000"))
        self.assertIn("MAC", decode("<", "R 9862"))
        self.assertIn("already used", decode("<", "R DC0E12 9000"))
        self.assertIn("never the key", decode("<", "PROV KI_FP 1a2b3c SEALED 00"))
        self.assertEqual(decode("<", "SCREEN DRAWN REPLAY BLOCKED"), "on its screen now")

    def test_screen_readback_follows_the_sim(self):
        from fake_sim import FakeLink
        link = FakeLink()
        self.assertEqual(link.screen(), "SCREEN NONE -")
        link.detect()
        self.assertEqual(link.screen(), "SCREEN DRAWN SIM READY KEY 7d2ed9")
        link.info()  # info doesn't change the screen
        link.apdu("00A40004026F07")
        self.assertEqual(link.screen(), "SCREEN DRAWN SIM READY KEY 7d2ed9")
        link.screen()
        self.assertTrue(link.screen().startswith("SCREEN DRAWN SIM READY"))  # reading doesn't change it

    def test_certificate_and_unplug(self):
        import tempfile
        from pathlib import Path
        import dashboard
        with tempfile.TemporaryDirectory() as d:
            b = dashboard.Board("simulated", fake=True)
            b.station.path = Path(d) / "s.json"
            b.connect()
            self.assertTrue(b.state()["connected"])
            b.st_call(b.station.detect)
            b.wt_prepare("provision"); b.wt_send()
            b.st_call(b.station.register, "Meter 7")
            b.st_call(b.station.start_verify)
            for c in ("login", "fake", "replay", "wrongkey"):
                b.wt_prepare(c); b.wt_send()
            v = b.st_call(b.station.finish_verify)
            cert = v["station"]["rows"][0]["certificate"]
            self.assertEqual(cert["result"], "PASSED 4/4")
            self.assertTrue(cert["simulated"])
            self.assertEqual([c["evidence"][:6] for c in cert["checks"]], ["R DB08", "R 9862", "R DC0E", "R 9862"])
            self.assertEqual(cert["chip_screen"], "SCREEN DRAWN TESTED OK:1 BLOCKED:3")
            self.assertEqual(v["screen"]["text"], "TESTED OK:1 BLOCKED:3")
            self.assertNotIn("SEALED", (Path(d) / "s.json").read_text())
            # pull the plug: the station must say so, not keep a reassuring "connected"
            b.fake, b.port = False, "/dev/does-not-exist"
            st = b.state()
            self.assertFalse(st["connected"])
            self.assertFalse(st["port_present"])
            self.assertIn("SIM not present", st["error"])


class TestLiveTiming(unittest.TestCase):
    def test_reply_has_response_time_and_exchange_points_at_it(self):
        import dashboard
        b = dashboard.Board("simulated", fake=True)
        b.connect()
        b.wt_prepare("replay"); b.wt_send()
        b.wt_prepare("login"); v = b.wt_send()
        reply = next(w for w in v["wire"] if w["n"] == v["reply_ref"])
        self.assertEqual(reply["dir"], "<")
        self.assertTrue(reply["text"].startswith("R "))
        self.assertIsNotNone(reply["resp"])
        self.assertLessEqual(reply["resp"], reply["rtt"])


class TestPowerOff(unittest.TestCase):
    """The SIM keeps its chip-made key, IMSI and replay counter through power-off (persist.rs)."""

    def test_saved_sim_survives_and_still_refuses_replays(self):
        from fake_sim import FakeLink
        from network import Network
        link = FakeLink()
        self.assertIn("SAVED no", link.info())
        net = Network.from_provision(link.provision())
        link.set_imsi("001010000000005")
        ch = net.challenge()
        self.assertTrue(link.command("sim apdu " + ch.apdu()).startswith("R DB08"))
        before = link.info()
        self.assertIn("SAVED yes", before)

        link.sim.power_cycle()
        self.assertEqual(link.info(), before)  # same key, IMSI and replay counter
        self.assertTrue(link.command("sim apdu " + ch.apdu()).startswith("R DC0E"))  # replay still refused
        self.assertTrue(link.command("sim apdu " + net.challenge().apdu()).startswith("R DB08"))

        link.test_key()  # retire wipes the saved copy
        link.sim.power_cycle()
        self.assertIn("KEY test SAVED no", link.info())


class TestAutoDetect(unittest.TestCase):
    def test_connect_reads_the_sim_by_itself(self):
        import dashboard
        b = dashboard.Board("simulated", fake=True)
        b.connect()
        st = b.state()["station"]
        self.assertIsNotNone(st["sim"])
        self.assertEqual(st["sim"]["imsi"], "001010000000001")
        self.assertGreaterEqual(st["stage"], 1)  # Detect is already done
        self.assertEqual(b.screen["text"], "SIM READY KEY 7d2ed9")

    def test_unplug_forgets_and_replug_connects_once(self):
        import os, tempfile, time, dashboard
        with tempfile.TemporaryDirectory() as d:
            port = os.path.join(d, "usbmodem")
            b = dashboard.Board(port, fake=True)
            b.connect()
            b.fake, b.port = False, port  # from here on, presence is the port file
            calls = []
            b._auto_connect = lambda: (calls.append(1), setattr(b, "connecting", False))
            st = b.state()  # no port file: unplugged
            self.assertFalse(st["connected"])
            self.assertIsNone(st["station"]["sim"])
            open(port, "w").close()  # plugged back in
            b.state(); b.state(); time.sleep(0.05); b.state()
            self.assertEqual(len(calls), 1)  # one connect per plug-in, never a retry loop
