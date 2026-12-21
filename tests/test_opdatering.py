"""Opdatering fra GUI'en: opdater.sh mod rigtige git-repoer, og API'et omkring den."""
import base64, os, shutil, sqlite3, subprocess, sys, tempfile, time, unittest
from unittest import mock
ROD = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, ROD)

_tmp0 = tempfile.mkdtemp()
os.environ.setdefault('NGRAVE_DB', os.path.join(_tmp0, 'o.db'))
os.environ.setdefault('NGRAVE_AUTH_USER', 'u')
os.environ.setdefault('NGRAVE_AUTH_PASS', 'p')
os.environ.setdefault('NGRAVE_UPDATE_LOG', os.path.join(_tmp0, 'u.log'))
os.environ.setdefault('NGRAVE_HEARTBEAT', os.path.join(_tmp0, 'hb'))
import app as A  # noqa: E402

AUTH = {'Authorization': 'Basic ' + base64.b64encode(
    f"{os.environ['NGRAVE_AUTH_USER']}:{os.environ['NGRAVE_AUTH_PASS']}".encode()).decode()}
APP = '''import os, sqlite3
def init_db():
    with sqlite3.connect(os.environ["NGRAVE_DB"]) as db:
        db.execute("CREATE TABLE IF NOT EXISTS ny%s (id)")
'''


def git(cwd, *a):
    return subprocess.run(['git', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false',
                           '-c', 'tag.gpgsign=false', *a], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


@unittest.skipUnless(shutil.which('git') and shutil.which('flock'), 'kræver git og flock')
class Script(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.mkdtemp()
        self.kilde, self.inst = os.path.join(self.t, 'kilde'), os.path.join(self.t, 'inst')
        os.mkdir(self.kilde)
        git(self.kilde, 'init', '-q', '-b', 'main')
        shutil.copy(os.path.join(ROD, 'opdater.sh'), self.kilde)
        with open(os.path.join(self.kilde, '.gitignore'), 'w') as f:
            f.write('venv/\n*.db\n/backup/\n*.log\n__pycache__/\n/.last-update-check\n')
        self.udgiv('1', 'v6.2')

    def tearDown(self):
        shutil.rmtree(self.t, ignore_errors=True)

    def udgiv(self, nr, tag=None, app=None, krav='flask\n'):
        for navn, tekst in (('app.py', app or APP % nr), ('requirements.txt', krav)):
            with open(os.path.join(self.kilde, navn), 'w') as f:
                f.write(tekst)
        git(self.kilde, 'add', '-A')
        git(self.kilde, 'commit', '-q', '--allow-empty', '-m', f'Ændring {nr}')
        if tag:
            git(self.kilde, 'tag', tag)

    def installer(self, ref, pip_ok=True):
        git(self.t, 'clone', '-q', self.kilde, self.inst)
        git(self.inst, 'checkout', '-q', ref)
        os.makedirs(os.path.join(self.inst, 'venv', 'bin'))
        os.symlink(sys.executable, os.path.join(self.inst, 'venv', 'bin', 'python'))
        os.symlink('/bin/true' if pip_ok else '/bin/false', os.path.join(self.inst, 'venv', 'bin', 'pip'))
        self.db = os.path.join(self.inst, 'ngrave.db')
        with sqlite3.connect(self.db) as db:
            db.execute("CREATE TABLE templates (navn)")
            db.execute("INSERT INTO templates VALUES ('Vigtig')")

    def koer(self, *a):
        env = dict(os.environ, NGRAVE_INSTALL_DIR=self.inst, NGRAVE_DB=self.db, NGRAVE_UPDATE_LOG=os.path.join(self.inst, 'x.log'))
        p = subprocess.run(['bash', os.path.join(self.inst, 'opdater.sh'), *a], env=env, capture_output=True, text=True)
        return p.returncode, dict(l.split('=', 1) for l in p.stdout.splitlines() if '=' in l), p.stderr

    def version(self):
        return git(self.inst, 'describe', '--tags', '--always')

    def tabeller(self, fil):
        with sqlite3.connect(fil) as db:
            return {r[0] for r in db.execute("SELECT name FROM sqlite_master")}

    def test_tjek_aendrer_intet_og_web_opdaterer_med_backup(self):
        self.installer('v6.2')
        self.assertEqual(self.koer('tjek')[1]['art'], 'ingen')
        self.assertEqual(self.koer('web')[:2], (0, {'resultat': 'ingen'}))
        self.udgiv('2', 'v6.3')
        kode, ud, err = self.koer('tjek')
        self.assertEqual((kode, ud['art'], ud['maal'], ud['version'], ud['nyt']), (0, 'tag', 'v6.3', 'v6.2', 'Ændring 2'), err)
        self.assertEqual(self.version(), 'v6.2')
        kode, ud, err = self.koer('web')
        self.assertEqual((kode, ud), (0, {'resultat': 'opdateret', 'maal': 'v6.3'}), err)
        self.assertEqual(self.version(), 'v6.3')
        kopier = [f for f in os.listdir(os.path.join(self.inst, 'backup')) if not f.startswith('.')]
        self.assertEqual(len(kopier), 1)
        # kopien er databasen som den var; afprøvningen har hverken rørt den eller den rigtige
        self.assertEqual(self.tabeller(os.path.join(self.inst, 'backup', kopier[0])), {'templates'})
        self.assertEqual(self.tabeller(self.db), {'templates'})
        self.assertFalse(os.path.exists(os.path.join(self.inst, 'backup', '.proeve.db')))

    def test_version_der_ikke_kan_starte_rulles_tilbage(self):
        self.installer('v6.2')
        self.udgiv('2', 'v6.3', app='import findes_ikke\n')
        kode, ud, _ = self.koer('web')
        self.assertEqual(kode, 1)
        self.assertIn('sat tilbage', ud['fejl'])
        self.assertEqual(self.version(), 'v6.2')
        self.assertEqual(git(self.inst, 'status', '--porcelain'), '')

    def test_manglende_nye_pakker_rulles_tilbage(self):
        self.installer('v6.2', pip_ok=False)
        self.udgiv('2', 'v6.3')                       # samme pakker: pip-fejl er ligegyldig
        self.assertEqual(self.koer('web')[0], 0)
        self.udgiv('3', 'v6.4', krav='flask\nnyt\n')
        kode, ud, _ = self.koer('web')
        self.assertEqual((kode, self.version()), (1, 'v6.3'))
        self.assertIn('pakker', ud['fejl'])

    def test_branch_installation(self):
        git(self.kilde, 'checkout', '-q', '-b', 'udvikling'); self.udgiv('2')
        self.installer('udvikling')
        self.assertEqual(self.koer('tjek')[1]['art'], 'ingen')        # nyere end v6.2: ingen nedgradering
        self.udgiv('3')
        self.assertEqual(self.koer('tjek')[1]['art'], 'branch')
        self.assertEqual(self.koer()[0], 0)                           # natlig: følger ikke branchen
        self.assertEqual(self.koer('tjek')[1]['art'], 'branch')
        self.assertEqual(self.koer('web')[1]['resultat'], 'opdateret')
        self.assertEqual(git(self.inst, 'rev-parse', 'HEAD'), git(self.kilde, 'rev-parse', 'HEAD'))
        self.udgiv('4', app='raise SystemExit(1)\n')                  # defekt: tilbage på samme commit og branch
        foer = git(self.inst, 'rev-parse', 'HEAD')
        self.assertEqual(self.koer('web')[0], 1)
        self.assertEqual((git(self.inst, 'rev-parse', 'HEAD'), git(self.inst, 'branch', '--show-current')), (foer, 'udvikling'))
        self.udgiv('5', 'v6.3')                                       # taggen vinder over branchen
        self.assertEqual(self.koer('tjek')[1]['maal'], 'v6.3')

    def test_main_uden_nyt_tag_giver_ingen_opdatering(self):
        self.installer('main'); self.udgiv('2')
        self.assertEqual(self.koer('tjek')[1]['art'], 'ingen')

    def test_beta_tag_kun_paa_beta_kanal(self):
        if os.path.exists('/etc/ngrave/channel'):
            self.skipTest('kører på en nGrave-server')
        self.installer('v6.2'); self.udgiv('2', 'v6.3-beta1')
        self.assertEqual(self.koer('tjek')[1]['art'], 'ingen')
        with open(os.path.join(self.inst, 'channel'), 'w') as f:
            f.write('beta\n')
        self.assertEqual(self.koer('tjek')[1]['maal'], 'v6.3-beta1')

    def test_ingen_forbindelse(self):
        self.installer('v6.2'); shutil.rmtree(self.kilde)
        kode, ud, _ = self.koer('tjek')
        self.assertEqual(kode, 1)
        self.assertIn('fetch fejlede', ud['fejl'])


class Api(unittest.TestCase):
    def setUp(self):
        self._db = A.DB
        A.DB = os.path.join(tempfile.mkdtemp(), 'api.db')
        A.init_db()
        self.c = A.app.test_client()
        A._opdatering.update(igang=False, trin='', fejl=None, resultat=None)
        A._pause_koe.clear()

    def tearDown(self):
        A.DB = self._db
        A._pause_koe.clear()

    def test_kraever_login_og_json(self):
        for sti in ('/api/opdatering/tjek', '/api/opdatering/start'):
            self.assertEqual(self.c.post(sti, json={}).status_code, 401)
            self.assertEqual(self.c.post(sti, data='x=1', headers=AUTH).status_code, 415)

    def test_afviser_uden_systemd(self):
        with mock.patch.dict(os.environ):
            os.environ.pop('INVOCATION_ID', None)
            self.assertEqual(self.c.post('/api/opdatering/start', json={}, headers=AUTH).status_code, 409)

    def test_opdateret_genstarter_og_holder_koeen_paa_pause(self):
        with mock.patch.object(A, '_koer_opdater', return_value=(True, {'resultat': 'opdateret', 'maal': 'v9'})), \
             mock.patch.object(A.os, 'kill') as kill:
            A._opdater_nu()
        kill.assert_called_once_with(os.getpid(), A.signal.SIGTERM)
        self.assertTrue(A._pause_koe.is_set())

    def test_fejl_genstarter_ikke_og_aabner_koeen_igen(self):
        with mock.patch.object(A, '_koer_opdater', return_value=(False, {'fejl': 'øv'})), mock.patch.object(A.os, 'kill') as kill:
            A._opdater_nu()
        kill.assert_not_called()
        self.assertFalse(A._pause_koe.is_set())
        self.assertEqual((A._opdatering['fejl'], A._opdatering['igang']), ('øv', False))

    def test_opdaterer_ikke_mens_der_sendes(self):
        with mock.patch.object(A, '_antal_koerende', return_value=1), mock.patch.object(A, 'OPDATERING_VENT_MAX', 0.1), \
             mock.patch.object(A, '_koer_opdater') as k:
            A._opdater_nu()
        k.assert_not_called()
        self.assertIn('sendes stadig', A._opdatering['fejl'])

    def test_kun_en_ad_gangen(self):
        A._opdatering['igang'] = True
        with mock.patch.dict(os.environ, INVOCATION_ID='x'):
            self.assertEqual(self.c.post('/api/opdatering/start', json={}, headers=AUTH).status_code, 409)
        self.assertEqual(self.c.post('/api/opdatering/tjek', json={}, headers=AUTH).status_code, 409)


if __name__ == '__main__':
    unittest.main()
