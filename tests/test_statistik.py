"""Oprydning i køen skjuler jobs (sletter dem aldrig), og statistikken tæller dem med."""
import base64, csv, hashlib, io, os, sqlite3, subprocess, sys, tempfile, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

_tmp0 = tempfile.mkdtemp()
os.environ.setdefault('NGRAVE_DB', os.path.join(_tmp0, 's.db'))
os.environ.setdefault('NGRAVE_AUTH_USER', 'u')
os.environ.setdefault('NGRAVE_AUTH_PASS', 'p')
os.environ.setdefault('NGRAVE_UPDATE_LOG', os.path.join(_tmp0, 'u.log'))
os.environ.setdefault('NGRAVE_HEARTBEAT', os.path.join(_tmp0, 'hb'))
import app as A  # noqa: E402

AUTH = {'Authorization': 'Basic ' + base64.b64encode(
    f"{os.environ['NGRAVE_AUTH_USER']}:{os.environ['NGRAVE_AUTH_PASS']}".encode()).decode()}


class Statistik(unittest.TestCase):
    def setUp(self):
        self._db = A.DB
        A.DB = os.path.join(tempfile.mkdtemp(), 'stat.db')
        A.init_db()
        self.c = A.app.test_client()
        with sqlite3.connect(A.DB) as db:
            self.mid = db.execute("INSERT INTO maskiner (navn,model,ip,port,protokol) VALUES ('S5 A','S5','127.0.0.1',9,'gcode')").lastrowid
            self.tid = db.execute("SELECT id FROM templates ORDER BY id LIMIT 1").fetchone()[0]

    def tearDown(self):
        A.DB = self._db

    def batch(self, antal, status='done', faerdig='2026-11-05 10:00:00.123456', besked=None, kode=None, navn='b'):
        with sqlite3.connect(A.DB) as db:
            b = db.execute("INSERT INTO job_batches (navn,template_id,maskine_id,loebe_til,status,faerdig,fejl_besked,fejl_kode) "
                           "VALUES (?,?,?,?,?,?,?,?)", (navn, self.tid, self.mid, antal, status, faerdig, besked, kode)).lastrowid
            for i in range(antal):
                db.execute("INSERT INTO jobs (batch_id,slot_nr,slot_x_mm,slot_y_mm,status) VALUES (?,?,0,0,?)", (b, i + 1, status))
        return b

    def skilt(self, status='done', faerdig='2026-12-01 08:00:00'):
        with sqlite3.connect(A.DB) as db:
            return db.execute("INSERT INTO skilte_jobs (navn,maskine_id,skilt_bredde_mm,skilt_hoejde_mm,linjer_json,status,faerdig) "
                              "VALUES ('s',?,100,20,'[]',?,?)", (self.mid, status, faerdig)).lastrowid

    def hent(self, q=''):
        r = self.c.get('/api/statistik' + q, headers=AUTH)
        self.assertEqual(r.status_code, 200, r.data)
        return r.get_json()

    def post(self, sti, data=None):
        return self.c.post(sti, json=data or {}, headers=AUTH)

    def antal(self, tabel):
        with sqlite3.connect(A.DB) as db:
            return db.execute(f"SELECT COUNT(*) FROM {tabel}").fetchone()[0]

    def test_oprydning_bevarer_raekker_og_statistik(self):
        self.batch(20); self.batch(5, faerdig='2026-12-02 09:00:00'); self.skilt()
        foer = self.hent()
        self.assertEqual((foer['total']['noegler'], foer['total']['jobs'], foer['total']['skilte']), (25, 2, 1))
        self.assertEqual(self.post('/api/jobkoe/ryd-op', {'type': 'noegler'}).get_json()['ryddet'], 2)
        self.assertEqual(self.post('/api/jobkoe/ryd-op', {'type': 'skilte'}).get_json()['ryddet'], 1)
        self.assertEqual(self.c.get('/api/batches', headers=AUTH).get_json(), [])
        self.assertEqual(self.c.get('/api/skilte', headers=AUTH).get_json(), [])
        self.assertEqual((self.antal('job_batches'), self.antal('jobs'), self.antal('skilte_jobs')), (2, 25, 1))
        self.assertEqual(self.hent(), foer)
        # anden oprydning rører ikke de allerede ryddede
        self.assertEqual(self.post('/api/jobkoe/ryd-op', {'type': 'noegler'}).get_json()['ryddet'], 0)

    def test_oprydning_roerer_ikke_ventende(self):
        for st in ('pending', 'on-hold', 'running'):
            self.batch(1, status=st, faerdig=None)
        self.post('/api/jobkoe/ryd-op', {'type': 'noegler'})
        self.assertEqual(len(self.c.get('/api/batches', headers=AUTH).get_json()), 3)

    def test_fjern_af_faerdigt_job_bevarer_det_men_ventende_slettes(self):
        f, v, s = self.batch(4), self.batch(3, status='pending', faerdig=None), self.skilt()
        for sti in (f'/api/batches/{f}/annuller', f'/api/batches/{v}/annuller', f'/api/skilte/{s}/annuller'):
            self.assertTrue(self.post(sti).get_json()['ok'])
        self.assertEqual((self.antal('job_batches'), self.antal('jobs'), self.antal('skilte_jobs')), (1, 4, 1))
        self.assertEqual(self.hent()['total']['noegler'], 4)

    def test_kun_graverede_taeller(self):
        self.batch(2)
        self.batch(7, status='fejl'); self.batch(7, status='pending', faerdig=None)
        self.batch(7, besked='TESTSERVER: ikke sendt til maskinen')
        self.batch(1, besked='Sendt efter 2 forsøg')
        self.assertEqual(self.hent()['total']['noegler'], 3)

    def test_perioder_og_datofilter(self):
        self.batch(2, faerdig='2026-11-30 23:59:59.9'); self.batch(3, faerdig='2026-12-01 00:00:00'); self.skilt()
        d = self.hent()
        self.assertEqual([(p['navn'], p['noegler'], p['jobs'], p['skilte']) for p in d['perioder']], [('2026-12', 3, 1, 1), ('2026-11', 2, 1, 0)])
        self.assertEqual((d['total']['foerste'], d['total']['seneste']), ('2026-11-30', '2026-12-01'))
        self.assertEqual(self.hent('?til=2026-11-30')['total']['noegler'], 2)
        self.assertEqual(self.hent('?fra=2026-12-01&gruppe=dag')['perioder'][0]['navn'], '2026-12-01')
        self.assertEqual(self.hent('?gruppe=aar')['perioder'][0]['noegler'], 5)
        for q in ('?fra=i-gaar', '?gruppe=x', '?til=2026-13-01'):
            self.assertEqual(self.c.get('/api/statistik' + q, headers=AUTH).status_code, 400)

    def test_tom_database(self):
        d = self.hent()
        self.assertEqual((d['total']['noegler'], d['total']['foerste'], d['perioder']), (0, None, []))

    def test_oprettet_nogensinde_overlever_gammel_sletning(self):
        self.batch(6)
        with sqlite3.connect(A.DB) as db:     # som v6.1.1's oprydning gjorde
            db.execute("DELETE FROM jobs"); db.execute("DELETE FROM job_batches")
        d = self.hent()
        self.assertEqual((d['total']['noegler'], d['oprettet_nogensinde']['noegler'], d['oprettet_nogensinde']['jobs']), (0, 6, 1))

    def test_csv(self):
        self.batch(12, navn='=1+1 Ærø'); self.skilt()
        r = self.c.get('/api/statistik.csv', headers=AUTH)
        self.assertIn('attachment', r.headers['Content-Disposition'])
        rows = list(csv.reader(io.StringIO(r.data.decode('utf-8-sig')), delimiter=';'))
        self.assertEqual(len(rows), 3)
        self.assertEqual((rows[1][0], rows[1][1], rows[1][4], rows[1][7]), ('2026-11-05', '10:00:00', "'=1+1 Ærø", '12'))
        self.assertEqual(self.c.get('/api/statistik.csv').status_code, 401)

    def test_ryddet_job_saettes_ikke_i_koe_igen(self):
        self.batch(1, status='fejl', kode='forbindelse')
        self.post('/api/jobkoe/ryd-op', {'type': 'noegler'})
        self.assertEqual(self.post('/api/jobkoe/gentag-fejlede').get_json()['noegler'], 0)

    def test_gentag_goer_et_ryddet_job_synligt(self):
        b = self.batch(1, status='fejl')
        self.post('/api/jobkoe/ryd-op', {'type': 'noegler'})
        self.post(f'/api/batches/{b}/gentag')
        self.assertEqual([x['id'] for x in self.c.get('/api/batches', headers=AUTH).get_json()], [b])

    def test_template_brugt_af_ryddet_job_slettes_ikke(self):
        self.batch(1)
        self.post('/api/jobkoe/ryd-op', {'type': 'noegler'})
        self.c.delete(f'/api/templates/{self.tid}', headers=AUTH)
        with sqlite3.connect(A.DB) as db:
            self.assertEqual(db.execute("SELECT aktiv FROM templates WHERE id=?", (self.tid,)).fetchone(), (0,))

    def test_gammel_database_faar_kolonnen_uden_at_miste_noget(self):
        self.batch(3)
        with sqlite3.connect(A.DB) as db:
            db.execute("ALTER TABLE job_batches DROP COLUMN ryddet"); db.execute("ALTER TABLE skilte_jobs DROP COLUMN ryddet")
        A.init_db()
        self.assertEqual(len(self.c.get('/api/batches', headers=AUTH).get_json()), 1)
        self.assertEqual(self.hent()['total']['noegler'], 3)


class Opdateringsscript(unittest.TestCase):
    def test_ngrave_update_er_uaendret_fra_v611(self):
        """v6.1.1-servere har filen med ændret mode (chmod +x). Ændres indholdet i repoet,
        afviser deres 'git checkout <ny version>', og INGEN af dem opdaterer. Ret opdater.sh."""
        with open(os.path.join(os.path.dirname(__file__), '..', 'ngrave-update.sh'), 'rb') as f:
            d = f.read()
        self.assertEqual(hashlib.sha1(b'blob %d\0' % len(d) + d).hexdigest(), 'd640dbd8f36558cb7546b1ed43b6fa403c741547')
        # Heller ikke filens mode i git må ændres (samme konflikt).
        rod = os.path.join(os.path.dirname(__file__), '..')
        r = subprocess.run(['git', 'ls-files', '-s', 'ngrave-update.sh'], cwd=rod, capture_output=True, text=True)
        if r.returncode or not r.stdout:
            self.skipTest('ikke et git-repo')
        self.assertTrue(r.stdout.startswith('100644 '), r.stdout)


if __name__ == '__main__':
    unittest.main()
