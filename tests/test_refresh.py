import json
import unittest
from unittest.mock import patch

from scripts.refresh_library import DEST, ROOT, ResearchAnalytics, build, catalogue, load_data_js, merged, normalize


class RefreshTests(unittest.TestCase):
    def setUp(self):
        self.base = load_data_js(ROOT / 'data.js')
        self.delta = json.loads(DEST.read_text(encoding='utf-8'))

    def test_current_library_and_links(self):
        data = merged(self.base, self.delta)
        self.assertEqual(self.delta['total'], len(data['works']))
        self.assertEqual(self.delta['index'], ResearchAnalytics(data).index)
        ids = {w['id'] for w in data['works']}
        self.assertEqual(len(ids), len(data['works']))
        self.assertTrue(set(self.delta['removed']).isdisjoint(ids))
        by_id = {w['id']: w for w in data['works']}
        for w in self.delta['works']:
            self.assertEqual(w, by_id[w['id']])
        self.assertEqual(data['works'][0]['date'], max(w['date'] for w in data['works']))

    def test_rejects_wrong_baseline_and_incomplete_catalogue(self):
        with self.assertRaises(ValueError):
            merged(self.base, dict(self.delta, base_date='1900-01-01'))
        with self.assertRaises(ValueError):
            build([], None, self.delta['checked'])

    def test_rejects_duplicate_ids(self):
        from unittest.mock import Mock
        with patch('scripts.refresh_library.request_bytes', return_value=(
                b'[{"id":18},{"id":18}]', {'X-WP-Total': '2'})), patch('scripts.refresh_library.time.sleep'):
            with self.assertRaises(ValueError):
                catalogue(Mock())

    def test_partial_byline_requires_review(self):
        r = {'_embedded': {'wp:term': []}, 'date':'2026-01-01','id':1}
        with self.assertRaisesRegex(ValueError, 'Review byline'):
            normalize(r, {'source_byline':'By: A, B','contributor_labels':['A']}, [])
