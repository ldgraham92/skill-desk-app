import sys
from pathlib import Path
import time
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'src'))
from skilldesk.usage_history import redact


class RedactionTests(unittest.TestCase):
    def test_common_credentials_and_paths(self):
        for value in ['AKIA'+'Z'*16, 'ASIA'+'A'*16, 'xoxb-'+'a'*24, 'xoxp-'+'3'*24,
                      'AIza'+'A'*35, 'sk_live_'+'a'*20, 'rk_live_'+'b'*20, 'npm_'+'a'*36]:
            with self.subTest(value=value):
                self.assertNotIn(value, redact('try '+value+' here'))
        for value in ['AWS_SECRET_ACCESS_KEY=private', 'DB_PASSWORD=private',
                      '"password": "my private key"', "api_key='private'",
                      'Authorization: Bearer private', 'authorization: Basic private==',
                      r'C:\Users\Jane Smith\private.txt', r'"D:\My Files\private folder\file"']:
            with self.subTest(value=value):
                self.assertNotIn('private', redact(value))

    def test_prose_and_performance(self):
        for value in ['A secret recipe', 'password == expected', 'def password(value):',
                      'https://example.org', 'x = {"name": "my password"}']:
            self.assertEqual(redact(value), value)
        self.assertEqual(redact('read /home/alice/config then retry'), 'read [local path] then retry')
        start = time.monotonic()
        for value in ['<instructions>', '-----BEGIN PRIVATE KEY-----', 'ab.', 'a_', ' ']:
            redact(value*10000)
        self.assertLess(time.monotonic()-start, 2)
