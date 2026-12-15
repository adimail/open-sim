"""Offline tests, no board needed:  python -m unittest test_offline -v"""
import json
import sys
import types
import unittest
from unittest import mock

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


class TestConnectCore(unittest.TestCase):
    """5. Connect: the sealed core record, its test against the chip, and the OsmoHLR importer."""

    def setUp(self):
        import tempfile
        from pathlib import Path
        from fake_sim import FakeLink
        from login import Demo
        from station import Station
        from walkthrough import Walkthrough
        self.dir = tempfile.TemporaryDirectory()
        self.path = Path(self.dir.name) / "subs.json"
        self.demo = Demo(FakeLink(), Network())
        self.wt = Walkthrough(self.demo)
        self.st = Station(self.path)
        self.st.detect(self.demo)
        self.wt.prepare("provision")
        self.wt.send()
        self.st.after_issue(self.demo, self.demo.net.k_fp)
        self.st.register(self.demo, "Line 3 sensor")

    def tearDown(self):
        self.dir.cleanup()

    def verify(self):
        self.st.start_verify(self.demo)
        for c in ("login", "fake", "replay", "wrongkey"):
            self.wt.prepare(c)
            self.st.record(c, self.wt.send()["result"]["tone"])
        self.st.finish_verify(self.demo)

    def test_refused_before_verify_and_for_unready_core(self):
        from station import StationError
        with self.assertRaises(StationError):
            self.st.core_record(self.demo, "osmocom", "opc")
        self.verify()
        with self.assertRaises(StationError):
            self.st.core_record(self.demo, "open5gs", "opc")

    def test_record_is_sealed_and_opens_to_the_sims_key(self):
        import json
        from core import CoreError, open_record
        self.verify()
        rec = self.st.core_record(self.demo, "osmocom", "opc")["record"]
        k, opc = open_record(rec)
        self.assertEqual(fingerprint(k), self.st.sim["fp"])
        self.assertEqual(opc, self.demo.net.m.opc)
        self.assertNotIn(k.hex(), json.dumps(rec))  # no plain key in the record
        self.assertNotIn(opc.hex(), json.dumps(rec))
        self.assertEqual(open_record(self.st.core_record(self.demo, "osmocom", "op")["record"])[1], opc)
        with self.assertRaises(CoreError):
            open_record(rec, b"wrong-transport!")

    def test_core_login_resyncs_then_replay_is_refused(self):
        self.verify()
        v = self.st.core_test(self.demo, "osmocom", "opc")
        first, replay = v["checks"]
        self.assertTrue(first["ok"] and replay["ok"])
        self.assertIn("DC 0E → resync", first["evidence"])  # a new core starts at SQN 0
        self.assertEqual(self.st.view(self.demo)["stage"], 4)  # 5 needs Connect: core and every system
        saved = self.path.read_text()
        self.assertIn("PASSED 2/2", saved)
        self.assertNotIn(v["record"]["k_sealed"], saved)  # the record is not kept on disk
        self.wt.prepare("login")  # the station's own network still logs in afterwards
        self.assertEqual(self.wt.send()["result"]["tone"], "ok")

    def test_importer_pushes_to_a_vty_and_dry_run_hides_keys(self):
        import io, json, os, socket, threading
        from contextlib import redirect_stdout
        import core_import
        from core import open_record
        self.verify()
        rec = self.st.core_record(self.demo, "osmocom", "opc")["record"]
        k, opc = open_record(rec)
        got = []
        srv = socket.socket(); srv.bind(("127.0.0.1", 0)); srv.listen(1)

        def serve():  # a tiny stand-in for OsmoHLR's console
            c, _ = srv.accept()
            c.sendall(b"Welcome to the OsmoHLR VTY\r\nOsmoHLR> ")
            buf = b""
            while True:
                d = c.recv(4096)
                if not d:
                    break
                buf += d
                while b"\r\n" in buf:
                    line, buf = buf.split(b"\r\n", 1)
                    got.append(line.decode())
                    c.sendall(b"\r\nOsmoHLR# ")
            c.close()
        t = threading.Thread(target=serve, daemon=True); t.start()
        path = os.path.join(self.dir.name, "rec.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(rec, f)
        out = io.StringIO()
        with redirect_stdout(out):
            self.assertEqual(core_import.main([path, "--dry-run"]), 0)
        self.assertNotIn(k.hex(), out.getvalue())
        with redirect_stdout(io.StringIO()):
            self.assertEqual(core_import.main([path, "--vty", f"127.0.0.1:{srv.getsockname()[1]}"]), 0)
        t.join(2); srv.close()
        self.assertEqual(got, ["enable", f"subscriber imsi {rec['imsi']} create",
                               f"subscriber imsi {rec['imsi']} update aud3g milenage k {k.hex()} opc {opc.hex()}"])


class TestSetupAndConnect(TestConnectCore):
    """00 Setup (computer, network, software) and 05 Connect delivering to all of them."""

    def setUp(self):
        from pathlib import Path
        import tempfile
        from bench_setup import Setup
        self._sdir = tempfile.TemporaryDirectory()
        self.setup_obj = Setup(Path(self._sdir.name) / "setup.json")
        super().setUp()

    def tearDown(self):
        super().tearDown()
        self._sdir.cleanup()

    def test_ready_needs_computer_and_network(self):
        su = self.setup_obj
        self.assertFalse(su.ready)
        self.assertFalse(su.view()["ready"])
        su.set_network("osmocom", "001", "01", "opc")
        self.assertFalse(su.ready, "network alone is not enough")
        su.set_computer(dict(ok=False, os="Linux"))
        self.assertFalse(su.ready, "a failed link check is not enough")
        su.set_computer(dict(ok=True, os="Linux"))
        self.assertTrue(su.ready)
        self.assertTrue(su.view()["ready"])

    def receiver(self, secret):
        import threading
        from http.server import HTTPServer
        from webhook_receiver import make_handler
        got = []
        srv = HTTPServer(("127.0.0.1", 0), make_handler(secret, log=got.append))
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)
        return f"http://127.0.0.1:{srv.server_port}/opensim", got

    def test_setup_validates_and_never_offers_a_key(self):
        from bench_setup import FIELDS, SetupError
        su = self.setup_obj
        for bad in [("open5gs", "001", "01", "opc"), ("osmocom", "01", "01", "opc"), ("osmocom", "001", "1", "opc")]:
            with self.assertRaises(SetupError):
                su.set_network(*bad)
        with self.assertRaises(SetupError):
            su.add_system("Inventory", "Inventory", "webhook", "", ["imsi"])  # webhook needs an address
        s = su.add_system("Inventory", "Inventory", "pull", "", ["imsi", "key", "k_sealed", "label"])
        self.assertEqual(s["fields"], ["imsi", "label"])  # unknown fields (and any key) are dropped
        self.assertFalse(any("key" == f or "sealed" in f for f in FIELDS))
        w = su.add_system("MES", "Factory MES", "webhook", "http://127.0.0.1:9/x", ["imsi"])
        self.assertNotIn(w["secret"], json.dumps(su.view()))  # the view never shows a secret

    def test_network_code_sets_the_imsi_prefix(self):
        from station import Station
        st = Station(self.path.with_name("other.json"))
        st.plmn = "99970"
        self.assertEqual(st.next_imsi(), "999700000000002")
        st.plmn = "310410"
        self.assertEqual(st.next_imsi(), "310410000000002")

    def test_connect_delivers_to_core_and_systems(self):
        self.verify()
        su = self.setup_obj
        wh = su.add_system("Plant inventory", "Inventory", "webhook", "http://placeholder", ["imsi", "label", "fingerprint"])
        wh["url"], got = self.receiver(wh["secret"])
        su.add_system("MES", "Factory MES", "pull", "", ["imsi", "result"])
        v = self.st.connect(self.demo, su)
        self.assertTrue(all(c["ok"] for c in v["checks"]))
        self.assertEqual([(d["name"], d["ok"], d["evidence"]) for d in v["deliveries"]],
                         [("Plant inventory", True, "HTTP 200"), ("MES", True, "ready at /api/v1/subscribers")])
        self.assertEqual(len(got), 1)
        self.assertTrue(got[0].startswith("sim.connected"))
        self.assertIn('"label": "Line 3 sensor"', got[0])
        self.assertNotIn("result", got[0])  # only the chosen fields
        self.assertEqual(self.st.view(self.demo)["stage"], 5)

    def test_wrong_secret_is_refused_and_connect_fails(self):
        self.verify()
        su = self.setup_obj
        wh = su.add_system("Inventory", "Inventory", "webhook", "http://placeholder", ["imsi"])
        wh["url"], got = self.receiver("not-the-secret")
        v = self.st.connect(self.demo, su)
        self.assertEqual(v["deliveries"][0]["evidence"], "HTTP 401")
        self.assertEqual(self.st.row(v["record"]["imsi"])["connect"]["result"], "FAILED")
        self.assertEqual(self.st.view(self.demo)["stage"], 4)

    def test_record_refused_for_a_sim_on_another_network(self):
        from station import StationError
        self.verify()
        with self.assertRaises(StationError):
            self.st.core_record(self.demo, "osmocom", "opc", "999", "70")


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


class TestReviewFixes(unittest.TestCase):
    """Bench fixes from the code review: thread safety, cross-site POSTs, honest certificate text."""

    def board(self):
        import tempfile
        from pathlib import Path
        import dashboard
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        b = dashboard.Board("simulated", fake=True)
        b.station.path, b.station.rows = Path(self.dir.name) / "s.json", []
        b.connect()
        return b

    def test_wire_survives_a_command_running_at_the_same_time(self):
        import threading
        b = self.board()
        stop = threading.Event()

        def chatter():  # a command thread appending wire lines while pages read them
            while not stop.is_set():
                b.link._record(">", "sim info")

        t = threading.Thread(target=chatter, daemon=True)
        t.start()
        try:
            for _ in range(300):
                b.wire()
                b.state()
        finally:
            stop.set()
            t.join()
        b._close()  # link is None: wire() must not raise
        self.assertEqual(b.wire(), [])

    def test_two_pages_start_only_one_reconnect(self):
        import os, tempfile, threading
        b = self.board()
        with tempfile.TemporaryDirectory() as d:
            port = os.path.join(d, "usbmodem")
            b.fake, b.port, b.was_present = False, port, False  # unplugged; plug-in comes next
            calls = []
            b._auto_connect = lambda: calls.append(1)  # stays "connecting", like a real connect
            open(port, "w").close()
            pages = [threading.Thread(target=b.state) for _ in range(8)]
            for p in pages:
                p.start()
            for p in pages:
                p.join()
            self.assertEqual(len(calls), 1)

    def test_actions_must_be_json(self):
        import dashboard
        b = self.board()
        c = dashboard.create_app(b).test_client()
        r = c.post("/api/station/detect", data={"x": "1"})  # what a cross-site HTML form sends
        self.assertEqual(r.status_code, 415)
        self.assertEqual(c.post("/api/station/detect", json={}).status_code, 200)  # what bench.js sends
        self.assertEqual(c.get("/api/state").status_code, 200)

    def test_certificate_matches_what_the_chip_now_saves(self):
        from station import LIMITS
        text = " ".join(LIMITS)
        self.assertNotIn("RAM-only", text)
        self.assertIn("wrapped", text)
        self.assertIn("One-way counters are never written", text)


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


class TestSimTrace(unittest.TestCase):
    """`sim trace`: the SIM reports its own checks; the station shows them instead of guessing."""

    def setUp(self):
        from fake_sim import FakeLink
        from login import Demo
        from walkthrough import Walkthrough
        self.link = FakeLink()
        self.net = Network()
        self.w = Walkthrough(Demo(self.link, self.net))

    def auth(self, sqn, break_mac=False):
        ch = self.net.challenge(sqn=sqn)
        apdu = ch.apdu()
        if break_mac:
            apdu = apdu[:-2] + ("00" if apdu[-2:] != "00" else "01")
        return self.link.command("sim apdu " + apdu)

    def test_parse(self):
        from sim_link import parse_trace
        self.assertEqual(parse_trace("T MAC OK SQN_RX 000000000012 SQN_HI 000000000011 RESULT ACCEPT"),
                         dict(mac_ok=True, sqn_rx=0x12, sqn_hi=0x11, result="ACCEPT"))
        self.assertEqual(parse_trace("T MAC BAD SQN_RX - SQN_HI 000000000011 RESULT FAKE")["sqn_rx"], None)
        for bad in ("T NONE", "", "R 9000", "T MAC OK SQN_RX zz SQN_HI 0 RESULT ACCEPT",
                    "sim [info|detect|apdu <hex>]"):
            self.assertIsNone(parse_trace(bad), bad)

    def test_simulated_sim_matches_the_chip_format(self):
        # the same three lines the chip's own test expects (usim.rs trace_reports_the_sims_own_checks)
        self.assertEqual(self.link.command("sim trace"), "T NONE")
        self.assertTrue(self.auth(0x12).startswith("R DB08"))
        self.assertEqual(self.link.command("sim trace"), "T MAC OK SQN_RX 000000000012 SQN_HI 000000000000 RESULT ACCEPT")
        self.assertTrue(self.auth(0x12).startswith("R DC0E"))
        self.assertEqual(self.link.command("sim trace"), "T MAC OK SQN_RX 000000000012 SQN_HI 000000000012 RESULT REPLAY")
        self.assertEqual(self.auth(0x13, break_mac=True), "R 9862")
        self.assertEqual(self.link.command("sim trace"), "T MAC BAD SQN_RX - SQN_HI 000000000012 RESULT FAKE")
        shown = self.link.screen()
        self.link.command("sim trace")
        self.assertEqual(self.link.screen(), shown)  # reading the trace never draws on the screen
        self.link.provision()
        self.assertEqual(self.link.command("sim trace"), "T NONE")  # a new key starts a new history

    def _scenario(self, name):
        self.w.prepare(name)
        return self.w.send()

    def test_steps_come_from_the_sims_trace(self):
        for name, mac, result in (("login", True, "ACCEPT"), ("fake", False, "FAKE"),
                                  ("wrongkey", False, "FAKE"), ("replay", True, "REPLAY")):
            v = self._scenario(name)
            t = self.w.p["sent"]["trace"]
            self.assertEqual((t["mac_ok"], t["result"]), (mac, result), name)
            steps = {s["title"]: s for s in v["steps"]}
            auth = steps["Network authentication"]
            self.assertIn(("Reported by", "the SIM itself (sim trace)"),
                          [(x["label"], x["value"]) for x in auth["values"]], name)
            ref = next(w for w in self.link.wire if w["n"] == auth["ref"])
            self.assertTrue(ref["text"].startswith("T MAC"), name)  # hover finds the chip's own line
            if mac:
                fresh = {x["label"]: x["value"] for x in steps["Freshness"]["values"]}
                self.assertEqual(fresh["Received"], str(t["sqn_rx"]))
                self.assertTrue(fresh["Highest accepted"].startswith(str(t["sqn_hi"])))

    def test_older_firmware_falls_back_without_hanging(self):
        real = self.link.sim.handle
        self.link.sim.handle = lambda line: ("sim [info|detect|apdu <hex>|summary|screen]"
                                             if line.strip() == "sim trace" else real(line))
        v = self._scenario("fake")
        self.assertIsNone(self.w.p["sent"]["trace"])
        auth = next(s for s in v["steps"] if s["title"] == "Network authentication")
        self.assertIn(("Reported by", "the station, from the reply"),
                      [(x["label"], x["value"]) for x in auth["values"]])
        self.assertEqual(v["result"]["tone"], "blocked")

    def test_decode(self):
        from trace import decode
        self.assertEqual(decode(">", "sim trace"), "ask the SIM what it checked in the last challenge")
        self.assertIn("fake network", decode("<", "T MAC BAD SQN_RX - SQN_HI 000000000012 RESULT FAKE"))
        self.assertIn("already used", decode("<", "T MAC OK SQN_RX 000000000012 SQN_HI 000000000012 RESULT REPLAY"))
        self.assertEqual(decode("<", "T NONE"), "no challenge checked yet")
        self.assertEqual(decode("<", "sim [info|apdu <hex>]"), "unknown command on this firmware")


class TestSerialRead(unittest.TestCase):
    """The real serial path: replies are taken as soon as they arrive, and an unknown command
    (usage line from older firmware) answers at once instead of timing out."""

    class Port:
        def __init__(self, data):
            self.data, self.sent = bytearray(data), bytearray()
        @property
        def in_waiting(self):
            return len(self.data)
        def read(self, n):
            out, self.data[:n] = bytes(self.data[:n]), b""
            return out
        def write(self, b):
            self.sent += b
        def flush(self):
            pass

    def link(self, data):
        from collections import deque
        from sim_link import SimLink
        import sim_link
        sim_link.PACE_S, self._pace = 0, sim_link.PACE_S
        l = SimLink.__new__(SimLink)
        l.s, l._buf, l.timeout = self.Port(data), b"", 1.0
        l.wire, l.wire_n = deque(maxlen=40), 0
        return l

    def tearDown(self):
        import sim_link
        sim_link.PACE_S = self._pace

    def test_echo_and_logs_are_skipped_and_timing_recorded(self):
        l = self.link(b"sim trace\r\nINFO: log\r\nT MAC OK SQN_RX 000000000001 SQN_HI 000000000000 RESULT ACCEPT\r\n")
        self.assertEqual(l.trace()["result"], "ACCEPT")
        self.assertEqual(bytes(l.s.sent), b"sim trace\r\n")
        rx = l.wire[-1]
        self.assertEqual(rx["dir"], "<")
        self.assertLessEqual(rx["resp"], rx["rtt"])

    def test_usage_line_is_an_answer(self):
        import time
        l = self.link(b"sim trace\r\nsim [info|detect|apdu <hex>]\r\n")
        t0 = time.perf_counter()
        self.assertIsNone(l.trace())
        self.assertLess(time.perf_counter() - t0, 0.5)


class TestVaultProcess(unittest.TestCase):
    def test_info_names_the_processes(self):
        from walkthrough import parse_info
        import dashboard
        line = "IMSI 001010000000002 KI_FP 1a2b3c SQN 000000000005 KEY chip SAVED yes VAULT 3 SHELL 2"
        for parse in (parse_info, dashboard.parse_info):
            d = parse(line)
            self.assertEqual((d["vault"], d["shell"], d["saved"], d["sqn"]), ("3", "2", True, 5))
        # older firmware: no process fields, nothing invented
        d = parse_info("IMSI 001010000000001 KI_FP 7d2ed9 SQN 000000000000 KEY test")
        self.assertEqual((d["vault"], d["shell"], d["saved"]), (None, None, False))


# ---------------------------------------------------------------- "works with what you already run"

# From libosmocore tests/osmo-auc-gen/osmo-auc-gen_test.ok (Osmocom's own expected outputs):
# K, OPc, RAND, SQN -> AUTN, RES, CK, IK (AMF 0000)
OSMO_VECTORS = [
    ("1dc4f974325cce611e54f516dc1fec56", "2a48162ff3edca4adf0b7b5e527d6c16", "6a61050765caa32c90371370e5d6dc2d", 0,
     "790c5d80c47b0000716ce00883bc39e1", "f511d3a7f06e6a30", "f0b29f50a7d873f30336473bdc35d04f", "6cf555588bb61ab2ff23cd333c05ed09"),
    ("2a48162ff3edca4adf0b7b5e527d6c16", "6a61050765caa32c90371370e5d6dc2d", "1dc4f974325cce611e54f516dc1fec56", 42,
     "434a46a71aeb0000fedc563f27a0916c", "912cdfaadd7b0154", "c350653d72f7a5bac3a27422e5186019", "d7213dd74860ccb8c14e54c0c4abc91c"),
    ("2a48162ff3edca4adf0b7b5e527d6c16", "1dc4f974325cce611e54f516dc1fec56", "6a61050765caa32c90371370e5d6dc2d", 281474976710655,
     "afb993e4f4b8000069cdeebb4a4b5b58", "7c04e86a67967fcd", "e740c156278705a14e1a99ba6d31334f", "c348c2fe2f3e1fb37a7ae1638163bd98"),
]

OSMO_SAMPLE_OUTPUT = """osmo-auc-gen (C) 2011-2023 by Harald Welte
This is FREE SOFTWARE with ABSOLUTELY NO WARRANTY

RAND:\t6a61050765caa32c90371370e5d6dc2d
AUTN:\t790c5d80c47b0000716ce00883bc39e1
IK:\t6cf555588bb61ab2ff23cd333c05ed09
CK:\tf0b29f50a7d873f30336473bdc35d04f
RES:\tf511d3a7f06e6a30
IMS nonce:\tamEFB2XKoyyQNxNw5dbcLXkMXYDEewAAcWzgCIO8OeE=
IMS res:\t9RHTp/BuajA=
SRES:\t057fb997
Kc:\t60524000cc5e5407
SQN:\t0
IND:\t0
"""


def _osmo_opts(args) -> dict:
    """['-3', '-a', 'milenage', '-k', K, ...] -> {'-a': 'milenage', '-k': K, ...} (bare flags like -3 skipped)."""
    return {f: v for f, v in zip(args, args[1:]) if f.startswith("-") and not v.startswith("-")}


def emulated_osmo_auc_gen(args):
    """Plumbing test double: answers like osmo-auc-gen, computed with OUR Milenage. It checks the wiring
    only; agreement with Osmocom's real code is OSMO_VECTORS above, and the real tool on the Pi."""
    a = _osmo_opts(args)
    m = Milenage(h(a["-k"]), op=h(a["-O"]))
    rand, sqn, amf = h(a["-r"]), int(a["-s"]).to_bytes(6, "big"), h(a["-f"])
    res, ck, ik, ak = m.f2345(rand)
    autn = bytes(x ^ y for x, y in zip(sqn, ak)) + amf + m.f1(rand, sqn, amf)[0]
    return (f"RAND:\t{rand.hex()}\nAUTN:\t{autn.hex()}\nIK:\t{ik.hex()}\nCK:\t{ck.hex()}\n"
            f"RES:\t{res.hex()}\nSQN:\t{int(a['-s'])}\nIND:\t0\n")


class TestOsmocom(unittest.TestCase):
    """Shot 3: challenges from Osmocom's osmo-auc-gen (libosmocore), an independent implementation."""

    def test_our_milenage_matches_osmocom_published_outputs(self):
        for k, opc, rand, sqn, autn, res, ck, ik in OSMO_VECTORS:
            m = Milenage(h(k), opc=h(opc))
            s = sqn.to_bytes(6, "big")
            r, c, i, ak = m.f2345(h(rand))
            mine = bytes(x ^ y for x, y in zip(s, ak)) + bytes(2) + m.f1(h(rand), s, bytes(2))[0]
            self.assertEqual((mine.hex(), r.hex(), c.hex(), i.hex()), (autn, res, ck, ik), f"SQN {sqn}")

    def test_parse_output(self):
        from osmocom import parse_output
        out = parse_output(OSMO_SAMPLE_OUTPUT)
        self.assertEqual((out["AUTN"], out["RES"], out["SQN"]), ("790c5d80c47b0000716ce00883bc39e1", "f511d3a7f06e6a30", "0"))

    def test_challenge_comes_from_the_tool_and_the_key_is_not_logged(self):
        from osmocom import OsmoNetwork
        _, _, rand, *_ = OSMO_VECTORS[0]  # the runner below returns this vector's output whatever the key
        calls = []
        net = OsmoNetwork(runner=lambda args: calls.append(args) or OSMO_SAMPLE_OUTPUT)
        ch = net.challenge(sqn=0, rand=h(rand))
        self.assertEqual((ch.autn.hex(), ch.xres.hex()), ("790c5d80c47b0000716ce00883bc39e1", "f511d3a7f06e6a30"))
        a = _osmo_opts(calls[0])
        self.assertEqual((calls[0][0], a["-a"], a["-s"], a["-r"], a["-f"], a["-k"]),
                         ("-3", "milenage", "0", rand, "8000", TEST_K.hex()))
        self.assertNotIn(TEST_K.hex(), net.last_command)
        self.assertIn("<K fp 7d2ed9>", net.last_command)

    def test_only_the_public_test_key(self):
        """The tool takes K on its command line (readable via ps): never a real or chip-made key."""
        from osmocom import OsmoNetwork, OsmocomError
        with self.assertRaises(OsmocomError):
            OsmoNetwork(k=bytes(range(16)))

    def test_provision_refused_before_the_chip_makes_a_key(self):
        from fake_sim import FakeLink
        from login import Demo
        from osmocom import OsmoNetwork
        link = FakeLink()
        d = Demo(link, OsmoNetwork(runner=emulated_osmo_auc_gen))
        r = d.provision()
        self.assertEqual((r["ok"], r["verdict"]), (False, "NOT WITH THIS NETWORK"))
        self.assertEqual(link.sim.src, "test")  # the chip was never asked for a key

    def test_testkey_keeps_osmocom(self):
        from fake_sim import FakeLink
        from login import Demo
        from osmocom import OsmoNetwork
        d = Demo(FakeLink(), OsmoNetwork(runner=emulated_osmo_auc_gen))
        d.testkey()
        self.assertIsInstance(d.net, OsmoNetwork)
        self.assertTrue(any("built by Osmocom" in line for line in d.login()["log"]))

    def test_hung_or_broken_tool_gives_a_clean_error(self):
        import subprocess
        import osmocom
        for exc in (subprocess.TimeoutExpired("osmo-auc-gen", 10), PermissionError("not executable")):
            with mock.patch("osmocom.shutil.which", return_value="/usr/bin/osmo-auc-gen"), \
                    mock.patch("osmocom.subprocess.run", side_effect=exc):
                with self.assertRaises(osmocom.OsmocomError):
                    osmocom.run_tool(["-3"])

    def test_tool_answering_a_different_sqn_is_refused(self):
        from osmocom import OsmoNetwork, OsmocomError
        _, _, rand, *_ = OSMO_VECTORS[0]
        net = OsmoNetwork(runner=lambda args: OSMO_SAMPLE_OUTPUT)  # always says SQN 0
        with self.assertRaises(OsmocomError):
            net.challenge(sqn=5, rand=h(rand))

    def test_missing_tool_says_how_to_install(self):
        import osmocom
        with mock.patch("osmocom.shutil.which", return_value=None):
            with self.assertRaises(osmocom.OsmocomError) as e:
                osmocom.run_tool(["-3"])
        self.assertIn("apt install libosmocore-utils", str(e.exception))

    def test_full_demo_against_simulated_sim(self):
        from fake_sim import FakeLink
        from login import Demo
        from osmocom import OsmoNetwork
        d = Demo(FakeLink(), OsmoNetwork(runner=emulated_osmo_auc_gen))
        results = [getattr(d, n)() for n in ("identity", "login", "replay", "fake", "wrongkey")]
        self.assertEqual([r["ok"] for r in results], [True] * 5, [r["verdict"] for r in results])
        self.assertTrue(any("built by Osmocom" in line for line in results[1]["log"]))


class TestAnyComputer(unittest.TestCase):
    """Shot 1: the Dabao is found on any OS, and 'is it plugged in?' works on Windows too."""

    def test_the_only_usb_serial_port_is_the_dabao(self):
        import sim_link
        P = mock.patch
        with P("sim_link.usb_serial_ports", return_value=["COM11"]), P("sim_link.sys.platform", "win32"):
            self.assertEqual(sim_link.find_port(), "COM11")
        with P("sim_link.usb_serial_ports", return_value=["/dev/cu.usbmodemCVLDN73"]), P("sim_link.sys.platform", "darwin"):
            self.assertEqual(sim_link.find_port(), "/dev/cu.usbmodemCVLDN73")
        with P("sim_link.usb_serial_ports", return_value=[]), P("sim_link.sys.platform", "linux"):
            self.assertEqual(sim_link.find_port(), "/dev/ttyACM0")  # as before on the Pi
        with P("sim_link.usb_serial_ports", return_value=["COM3", "COM11"]), P("sim_link.sys.platform", "win32"):
            self.assertEqual(sim_link.find_port(), "COM8")  # several: keep the old default, --port chooses

    def test_never_another_kind_of_usb_device_on_the_pi(self):
        """A USB-serial adapter (/dev/ttyUSB*) is not a Dabao: never auto-picked, never sent `boot`."""
        import sim_link
        with mock.patch("sim_link.usb_serial_ports", return_value=["/dev/ttyUSB0"]), \
                mock.patch("sim_link.sys.platform", "linux"):
            self.assertEqual(sim_link.find_port(), "/dev/ttyACM0")

    def test_dashboard_port_is_fixed_not_guessed(self):
        """The dashboard runs for hours across bootloader/app modes: it keeps the fixed default."""
        import sim_link
        with mock.patch("sim_link.usb_serial_ports", return_value=["COM7"]), \
                mock.patch("sim_link.sys.platform", "win32"):
            self.assertEqual(sim_link.default_port(), "COM8")

    def test_bluetooth_ports_are_not_usb(self):
        import sim_link
        ports = [types.SimpleNamespace(device="COM8", vid=None), types.SimpleNamespace(device="COM11", vid=0x1209)]
        with mock.patch.dict(sys.modules, _fake_list_ports(ports)):
            self.assertEqual(sim_link.usb_serial_ports(), ["COM11"])

    def test_port_exists_on_windows_asks_the_port_list(self):
        import sim_link
        ports = [types.SimpleNamespace(device="COM11", vid=0x1209)]
        with mock.patch.dict(sys.modules, _fake_list_ports(ports)), mock.patch("sim_link.sys.platform", "win32"):
            self.assertTrue(sim_link.port_exists("COM11"))
            self.assertTrue(sim_link.port_exists("com11"))
            self.assertFalse(sim_link.port_exists("COM8"))
        with mock.patch("sim_link.sys.platform", "linux"):
            self.assertTrue(sim_link.port_exists(__file__))
            self.assertFalse(sim_link.port_exists("/dev/does-not-exist"))


def _fake_list_ports(ports):
    """sys.modules entries for a pretend `serial.tools.list_ports` that lists `ports`."""
    lp = types.ModuleType("serial.tools.list_ports")
    lp.comports = lambda: ports
    tools = types.ModuleType("serial.tools")
    tools.list_ports = lp
    return {"serial.tools": tools, "serial.tools.list_ports": lp}


class TestIntegrationApi(unittest.TestCase):
    """Shot 2: other systems read the bench through /api/v1, and never get a key."""

    def setUp(self):
        import tempfile
        from pathlib import Path
        import dashboard
        self.dir = tempfile.TemporaryDirectory()
        self.b = dashboard.Board("simulated", fake=True)
        self.b.station.path, self.b.station.rows = Path(self.dir.name) / "s.json", []
        self.b.connect()
        self.c = dashboard.create_app(self.b).test_client()

    def tearDown(self):
        self.dir.cleanup()

    def test_sim_and_subscribers_without_keys(self):
        s = self.c.get("/api/v1/sim").get_json()
        self.assertEqual((s["api"], s["present"], s["simulated"], s["fingerprint"], s["key_origin"]),
                         ("open-sim/v1", True, True, "7d2ed9", "test"))
        b = self.b
        b.st_call(b.station.detect)
        b.wt_prepare("provision"); b.wt_send()
        b.st_call(b.station.register, "Line 3 sensor")
        s = self.c.get("/api/v1/sim").get_json()
        subs = self.c.get("/api/v1/subscribers").get_json()["subscribers"]
        self.assertEqual((s["key_origin"], s["label"], s["status"]), ("chip", "Line 3 sensor", "active"))
        self.assertEqual([(r["label"], r["fingerprint"], r["status"]) for r in subs],
                         [("Line 3 sensor", s["fingerprint"], "active")])
        key = b.demo.link.sim.k.hex()  # the simulated chip's real key: must appear nowhere
        for path in ("/api/v1/sim", "/api/v1/subscribers"):
            body = self.c.get(path).get_data(as_text=True).lower()
            self.assertNotIn(key, body)
            self.assertNotIn("sealed", body)

    def test_unplugged_sim_is_not_reported_as_present(self):
        self.b.fake, self.b.port = False, "/dev/does-not-exist"
        with mock.patch("sim_link.sys.platform", "linux"):
            s = self.c.get("/api/v1/sim").get_json()
        self.assertEqual((s["present"], s["imsi"], s["fingerprint"]), (False, None, None))

    def test_client_survives_broken_replies(self):
        """A half-sent, HTML or wrong-shape reply must be retried, not crash the live watcher."""
        import http.client
        import api_client
        for exc in (ValueError("not JSON"), KeyError("subscribers"), http.client.IncompleteRead(b"")):
            self.assertIsInstance(exc, api_client.ERRORS)

    def test_client_turns_changes_into_sentences(self):
        from api_client import changes
        sim = dict(present=True, imsi="001010000000002", fingerprint="3f9a1c", key_origin="chip", label=None)
        row = dict(imsi="001010000000002", label="Line 3 sensor", fingerprint="3f9a1c", status="active", result=None)
        empty = dict(sim=dict(sim, present=False), subscribers=[])
        plugged = dict(sim=dict(sim, fingerprint="7d2ed9", key_origin="test"), subscribers=[])
        issued = dict(sim=sim, subscribers=[])
        registered = dict(sim=sim, subscribers=[row])
        passed = dict(sim=sim, subscribers=[dict(row, result="PASSED 4/4")])
        retired = dict(sim=dict(sim, fingerprint="7d2ed9", key_origin="test"),
                       subscribers=[dict(row, result="PASSED 4/4", status="retired")])
        steps = [changes(a, b) for a, b in [(empty, plugged), (plugged, issued), (issued, registered),
                                            (registered, passed), (passed, retired), (retired, retired)]]
        self.assertTrue(steps[0][0].startswith("SIM plugged in: IMSI 001010000000002"))
        self.assertEqual(steps[1], ["New key issued in the chip: fingerprint 3f9a1c"])
        self.assertEqual(steps[2], ["Registered 'Line 3 sensor' (IMSI 001010000000002, key 3f9a1c)"])
        self.assertEqual(steps[3], ["Acceptance test PASSED 4/4: 'Line 3 sensor' (IMSI 001010000000002, key 3f9a1c)"])
        self.assertEqual(steps[4], ["SIM back on the public test key 7d2ed9",
                                    "Retired 'Line 3 sensor' (IMSI 001010000000002, key 3f9a1c)"])
        self.assertEqual(steps[5], [])



class TestPortAfterReset(unittest.TestCase):
    """On the board: after a RESET the Dabao came back as ttyACM1. The Pi dashboard must follow it."""

    def test_explicit_port_is_kept(self):
        from sim_link import resolve_port
        self.assertEqual(resolve_port("/dev/ttyACM5"), "/dev/ttyACM5")
        self.assertEqual(resolve_port("COM8"), "COM8")

    def test_auto_follows_the_usb_id(self):
        import sim_link
        with mock.patch.object(sim_link.glob, "glob", return_value=["/dev/serial/by-id/usb-Baochip_Dabao_X-if02"]), \
                mock.patch.object(sim_link.os.path, "realpath", return_value="/dev/ttyACM1"):
            self.assertEqual(sim_link.resolve_port("auto"), "/dev/ttyACM1")
        with mock.patch.object(sim_link.glob, "glob", return_value=[]):
            self.assertEqual(sim_link.resolve_port("auto"), "/dev/ttyACM0")

    def test_dashboard_default_is_auto_on_linux_only(self):
        import sim_link
        with mock.patch("sim_link.sys.platform", "linux"):
            self.assertEqual(sim_link.dashboard_port(), "auto")
        with mock.patch("sim_link.sys.platform", "win32"):
            self.assertEqual(sim_link.dashboard_port(), "COM8")

class TestPr6Fixes(unittest.TestCase):
    """Bugs found in review of PR #6, each pinned by a test."""

    def setUp(self):
        import tempfile
        from pathlib import Path
        import dashboard
        from bench_setup import Setup
        self.dir = tempfile.TemporaryDirectory()
        d = Path(self.dir.name)
        self.b = dashboard.Board("simulated", fake=True)
        self.b.station.path, self.b.station.rows = d / "s.json", []
        self.b.setup = Setup(d / "setup.json")
        self.b.connect()
        self.c = dashboard.create_app(self.b).test_client()

    def tearDown(self):
        self.dir.cleanup()

    def post(self, path, body=None):
        return self.c.post(path, json=body or {}).get_json()

    def setup_bench(self):
        self.post("/api/setup/computer/check")
        self.post("/api/setup/network", dict(core="osmocom", mcc="001", mnc="01", op_kind="opc"))

    def issue_and_verify(self):
        self.post("/api/station/detect")
        self.post("/api/wt/prepare/provision"); self.post("/api/wt/send")
        self.post("/api/station/register", {"label": "L"})
        self.post("/api/station/verify/start")
        for ck in ("login", "fake", "replay", "wrongkey"):
            self.post("/api/wt/prepare/" + ck); self.post("/api/wt/send")
        self.post("/api/station/verify/finish")

    def test_a_hung_system_does_not_freeze_the_other_buttons(self):
        import socket, threading, time
        hang = socket.socket(); hang.bind(("127.0.0.1", 0)); hang.listen(5)  # accepts, never answers
        self.addCleanup(hang.close)
        self.setup_bench()
        self.post("/api/setup/systems", dict(name="Hung MES", kind="Factory MES", delivery="webhook",
                                             url=f"http://127.0.0.1:{hang.getsockname()[1]}/x", fields=["imsi"]))
        self.issue_and_verify()
        done = {}
        t = threading.Thread(target=lambda: done.update(r=self.post("/api/deliver/run")))
        t.start(); time.sleep(0.5)
        t0 = time.time()
        self.post("/api/station/detect")
        self.assertLess(time.time() - t0, 2.0, "Detect waited for the webhook")
        t.join()
        r = done["r"]
        self.assertEqual([c["ok"] for c in r["checks"]], [True, True])
        self.assertFalse(r["deliveries"][0]["ok"])  # the hung system is reported, not hidden
        self.assertEqual(r["station"]["rows"][0]["connect"]["result"], "FAILED")
        self.assertFalse(r["setup"]["systems"][0]["last"]["ok"])

    def test_connect_needs_setup(self):
        self.issue_and_verify()  # (register is refused without Setup, so nothing to connect)
        r = self.post("/api/deliver/run")
        self.assertIn("Finish Setup first", r["error"])

    def test_send_test_reports_and_records(self):
        self.setup_bench()
        sid = self.post("/api/setup/systems", dict(name="MES", kind="Factory MES", delivery="pull", url="", fields=["imsi"]))["added"]
        r = self.post(f"/api/setup/systems/{sid}/test")
        self.assertTrue(r["test"]["ok"])
        self.assertEqual(r["setup"]["systems"][0]["last"]["event"], "test")
        self.assertIn("No such system", self.post("/api/setup/systems/nope/test")["error"])

    def test_transport_key_file_keeps_every_byte(self):
        from core_import import read_kt
        from core import CoreError
        tricky = bytes.fromhex("0a223344556677889900aabbccddee20")  # starts with a newline, ends with a space
        self.assertEqual(read_kt(tricky), tricky)
        self.assertEqual(read_kt(b"  " + tricky.hex().encode() + b"\n"), tricky)
        for bad in (b"", b"123", tricky + b"\n", b"zz" * 16):
            with self.assertRaises(CoreError):
                read_kt(bad)

    def test_receiver_answers_bad_requests(self):
        import http.client, threading
        from http.server import HTTPServer
        from webhook_receiver import make_handler
        from bench_setup import sign
        got = []
        srv = HTTPServer(("127.0.0.1", 0), make_handler("s3cret", log=got.append))
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close); self.addCleanup(srv.shutdown)

        def send(body, headers):
            c = http.client.HTTPConnection("127.0.0.1", srv.server_port, timeout=5)
            try:
                c.request("POST", "/opensim", body=body, headers=headers)
                return c.getresponse().status
            finally:
                c.close()
        self.assertEqual(send(b"{}", {"Content-Length": "abc"}), 400)
        self.assertEqual(send(b"not json", {"X-OpenSIM-Signature": sign("s3cret", b"not json")}), 400)
        self.assertEqual(send(b"{}", {"X-OpenSIM-Signature": "sha256=00"}), 401)
        ok = b'{"event": "sim.connected", "sim": {"imsi": "001010000000002"}}'
        self.assertEqual(send(ok, {"X-OpenSIM-Signature": sign("s3cret", ok)}), 200)


class TestAdminGate(unittest.TestCase):
    """imsi, provision and test-key change who the SIM is: each needs a fresh admin unlock
    (challenge answered under the transport key), like a real SIM's ADM key. Same rule as vault.rs."""

    def setUp(self):
        from fake_sim import FakeLink
        self.link = FakeLink()

    def raw(self, line):
        return self.link.command(line)

    def test_admin_commands_refused_without_unlock(self):
        for cmd in ("sim imsi 001010000000002", "sim provision", "sim test-key"):
            self.assertEqual(self.raw(cmd), "ERR admin required", cmd)
        self.assertTrue(self.raw("sim info").startswith("IMSI 001010000000001 KI_FP 7d2ed9"))

    def test_wrong_or_replayed_answer_refused(self):
        from network import admin_answer
        self.assertTrue(self.raw("sim admin " + "00" * 16).startswith("ERR admin"))  # no challenge asked
        c = self.raw("sim admin")
        self.assertTrue(c.startswith("ADM CHALLENGE "))
        self.assertEqual(self.raw("sim admin " + "00" * 16), "OK")  # taken, then checked by the command
        self.assertEqual(self.raw("sim provision"), "ERR admin refused")
        c = self.raw("sim admin")
        answer = "sim admin " + admin_answer(bytes.fromhex(c.split()[2]), "provision").hex()
        self.assertEqual(self.raw(answer), "OK")
        self.assertTrue(self.raw(answer).startswith("ERR admin"), "a recorded answer must not unlock again")
        self.assertEqual(self.raw("sim provision"), "ERR admin required")

    def test_one_unlock_one_command(self):
        self.assertTrue(self.link.admin("imsi 001010000000002"))
        self.assertEqual(self.raw("sim imsi 001010000000002"), "OK")
        self.assertEqual(self.raw("sim imsi 001010000000003"), "ERR admin required")
        self.assertTrue(self.link.admin("imsi 001010000000004"))
        self.raw("sim info")  # any other command uses the unlock up
        self.assertEqual(self.raw("sim imsi 001010000000004"), "ERR admin required")

    def test_an_answer_unlocks_only_its_own_command(self):
        self.link.provision()
        before = self.raw("sim info")
        self.assertTrue(self.link.admin("imsi 001010000000002"))  # the station's answer, for register
        self.assertEqual(self.raw("sim test-key"), "ERR admin refused")  # someone slips in a retire
        self.assertEqual(self.raw("sim info"), before)

    def test_answer_vectors_match_the_chip(self):
        """The same vectors as keys.rs (admin_answer_matches_the_station)."""
        from network import admin_answer
        n = bytes(range(16))
        self.assertEqual(admin_answer(n, "provision").hex(), "54ab421fc23727ca28dbf1d6d23c3020")
        self.assertEqual(admin_answer(n, "imsi 001010000000002").hex(), "e22caa2ca9c8b6a80306c69991156103")
        self.assertEqual(admin_answer(n, "test-key").hex(), "3477e4fde7588ff5d4835198adbe7f78")

    def test_station_helpers_unlock_by_themselves(self):
        self.assertTrue(self.link.provision().startswith("PROV KI_FP "))
        self.assertEqual(self.link.set_imsi("001010000000002"), "OK")
        self.assertEqual(self.link.test_key(), "OK")
        self.assertIn("admin unlock", " ".join(__import__("trace").decode(">", w["text"]) for w in self.link.wire))

    def test_reset_sqn_is_gone(self):
        self.assertFalse(self.raw("sim reset-sqn").startswith("OK"))

    def test_older_firmware_without_the_gate_still_works(self):
        sim = self.link.sim
        real = sim._handle
        sim._handle = lambda line: "sim [info|apdu <hex>|provision|test-key]" if line.startswith("sim admin") else real(line)
        self.assertFalse(self.link.admin("provision"))


class TestLogin(unittest.TestCase):
    """The dashboard listens on the network: other computers need the password."""

    def setUp(self):
        import tempfile
        from pathlib import Path
        import dashboard, access
        self.dir = tempfile.TemporaryDirectory()
        self.b = dashboard.Board("simulated", fake=True)
        self.b.station.path, self.b.station.rows = Path(self.dir.name) / "s.json", []
        self.b.connect()
        self.acc = dict(password="pw-1234", secret="s" * 64)
        self.app = dashboard.create_app(self.b, self.acc)
        self.remote = self.app.test_client()
        self.remote.environ_base["REMOTE_ADDR"] = "192.168.137.20"

    def tearDown(self):
        self.dir.cleanup()

    def test_other_computers_must_log_in(self):
        r = self.remote.get("/")
        self.assertEqual((r.status_code, r.headers["Location"].endswith("/login")), (302, True))
        self.assertEqual(self.remote.get("/api/state").status_code, 401)
        self.assertEqual(self.remote.post("/api/station/retire/001010000000001", json={}).status_code, 401)
        self.assertEqual(self.remote.get("/api/events").status_code, 401)
        self.assertEqual(self.remote.get("/login").status_code, 200)
        css = self.remote.get("/static/css/bench.css")
        self.assertEqual(css.status_code, 200)
        css.close()

    def test_wrong_then_right_password(self):
        self.assertEqual(self.remote.post("/login", data={"password": "nope"}).status_code, 401)
        r = self.remote.post("/login", data={"password": "pw-1234"})
        self.assertEqual(r.status_code, 302)
        self.assertEqual(self.remote.get("/api/state").status_code, 200)
        self.assertIn("SameSite=Strict", r.headers["Set-Cookie"])
        self.assertIn("HttpOnly", r.headers["Set-Cookie"])
        self.remote.get("/logout")
        self.assertEqual(self.remote.get("/api/state").status_code, 401)

    def test_systems_use_a_bearer_token(self):
        self.assertEqual(self.remote.get("/api/v1/subscribers").status_code, 401)
        ok = self.remote.get("/api/v1/subscribers", headers={"Authorization": "Bearer pw-1234"})
        self.assertEqual(ok.status_code, 200)
        bad = self.remote.get("/api/v1/subscribers", headers={"Authorization": "Bearer guess"})
        self.assertEqual(bad.status_code, 401)

    def test_guessing_is_locked_out(self):
        import access
        for _ in range(access.MAX_FAILS):
            self.remote.get("/api/v1/sim", headers={"Authorization": "Bearer guess"})
        r = self.remote.post("/login", data={"password": "pw-1234"})  # even the right one, for a while
        self.assertEqual(r.status_code, 429)

    def test_the_stations_own_screen_needs_no_login(self):
        local = self.app.test_client()  # REMOTE_ADDR 127.0.0.1
        self.assertEqual(local.get("/api/state").status_code, 200)
        self.assertEqual(local.get("/").status_code, 200)

    def test_password_made_once_and_kept_private(self):
        import os, tempfile, access
        from pathlib import Path
        old = os.environ.pop("OPENSIM_PASSWORD", None)
        try:
            with tempfile.TemporaryDirectory() as d:
                a = access.load(Path(d))
                self.assertRegex(a["password"], r"^[0-9a-f]{4}(-[0-9a-f]{4}){3}$")
                self.assertEqual(access.load(Path(d)), a, "the same password after a restart")
                os.environ["OPENSIM_PASSWORD"] = "chosen"
                self.assertEqual(access.load(Path(d))["password"], "chosen")
        finally:
            os.environ.pop("OPENSIM_PASSWORD", None)
            if old is not None:
                os.environ["OPENSIM_PASSWORD"] = old


class TestSecurityReview(unittest.TestCase):
    """Bugs found reviewing the security fixes, each pinned by a test."""

    def setUp(self):
        import tempfile
        from pathlib import Path
        import dashboard
        self.dir = tempfile.TemporaryDirectory()
        self.b = dashboard.Board("simulated", fake=True)
        self.b.station.path, self.b.station.rows = Path(self.dir.name) / "s.json", []
        self.b.connect()
        self.app = dashboard.create_app(self.b, dict(password="pw", secret="x" * 64))
        self.c = self.app.test_client()

    def tearDown(self):
        self.dir.cleanup()

    def test_a_refused_unlock_is_an_answer_not_a_lost_board(self):
        sim = self.b.link.sim
        real = sim._handle
        sim._handle = lambda line: "ERR admin refused" if line.startswith("sim admin ") else real(line)
        self.c.post("/api/station/detect", json={})
        self.c.post("/api/wt/prepare/provision", json={})
        r = self.c.post("/api/wt/send", json={}).get_json()
        self.assertIsNotNone(self.b.demo, "the link must stay up")
        self.assertFalse(r["result"]["tone"] == "ok")

    def test_retire_only_after_the_chip_confirms_the_wipe(self):
        from fake_sim import FakeLink
        from login import Demo
        from network import Network
        from station import Station, StationError
        from pathlib import Path
        st = Station(Path(self.dir.name) / "r.json")
        d = Demo(FakeLink(), Network())
        d.net = Network.from_provision(d.link.provision())
        d.link.set_imsi("001010000000002")
        st.rows.append(dict(imsi="001010000000002", label="L", fp=d.net.k_fp, issued="", status="active",
                            result=None, checked=None, chip_counts=None))
        st.sim = {"imsi": "001010000000002"}
        real = d.link.sim._handle
        d.link.sim._handle = lambda line: "ERR wipe failed: the saved key may return at power-on" if line == "sim test-key" else real(line)
        with self.assertRaises(StationError):
            st.retire(d, "001010000000002")
        self.assertEqual(st.row("001010000000002")["status"], "active", "not retired while the key is still on the chip")
        d.link.sim._handle = real
        st.retire(d, "001010000000002")
        self.assertEqual(st.row("001010000000002")["status"], "retired")
        self.assertTrue(d.link.info().startswith("IMSI 001010000000001 KI_FP 7d2ed9"))

    def test_dns_rebinding_needs_the_password(self):
        r = self.c.post("/api/station/retire/001010000000001", json={}, headers={"Host": "evil.example:5000"})
        self.assertEqual(r.status_code, 401)
        for host in ("localhost:5000", "127.0.0.1:5000", "[::1]:5000"):
            self.assertEqual(self.c.get("/api/state", headers={"Host": host}).status_code, 200, host)


if __name__ == "__main__":  # last, so every test class above is defined before it runs
    unittest.main()

