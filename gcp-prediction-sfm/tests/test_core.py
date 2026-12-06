import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / (name + '.py'))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod
worker, locator, i18n = (load(n) for n in ('fast_worker', 'locator', 'i18n'))

class CoreTests(unittest.TestCase):
    def test_catalogs(self):
        catalogs = i18n.load_languages()
        self.assertEqual(set(catalogs), {'en', 'pt-BR'})
        self.assertEqual(set(catalogs['en']['messages']), set(catalogs['pt-BR']['messages']))
        self.assertEqual(catalogs['en']['messages']['Testar conexão'], 'Test connection')
    def test_new_catalog(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            (p/'fr.json').write_text('{"name":"Français","messages":{"Testar conexão":"Tester"}}', encoding='utf-8')
            (p/'bad.json').write_text('invalid')
            self.assertEqual(list(i18n.load_languages(p)), ['fr'])
    def test_uuid(self):
        self.assertEqual(locator.safe_uuid('a1234567-1234-1234-1234-123456789abc'), 'a1234567-1234-1234-1234-123456789abc')
        for value in ('../../etc/passwd', None, 'x'*36):
            self.assertIsNone(locator.safe_uuid(value))
    def make_zip(self, folder, ref):
        archive = folder/'all.zip'
        with zipfile.ZipFile(archive,'w') as z:
            z.writestr('opensfm/reconstruction.json', json.dumps([{'shots':{'a':{}},'cameras':{'c':{}}}]))
            z.writestr('opensfm/reference_lla.json', json.dumps(ref))
            z.writestr('../../outside.txt', 'should never extract')
        return archive
    def test_extract_exact(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp); archive=self.make_zip(p, {'latitude':0,'longitude':0,'altitude':0})
            self.assertEqual(set(worker.extract_orientation(archive,p)), {'reconstruction.json','reference_lla.json'})
            self.assertEqual(set(x.name for x in p.iterdir()), {'all.zip','reconstruction.json','reference_lla.json'})
    def test_reject_bad_reference(self):
        for bad in (True, float('nan'), float('inf'), '0'):
            with tempfile.TemporaryDirectory() as tmp:
                p=Path(tmp); archive=self.make_zip(p, {'latitude':bad,'longitude':0,'altitude':0})
                with self.assertRaises(ValueError): worker.extract_orientation(archive,p)
                self.assertFalse((p/'reconstruction.json').exists())
    def test_missing_member(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp); archive=p/'all.zip'
            with zipfile.ZipFile(archive,'w') as z: z.writestr('other/reconstruction.json','[]')
            with self.assertRaises(ValueError): worker.extract_orientation(archive,p)

if __name__=='__main__': unittest.main()
