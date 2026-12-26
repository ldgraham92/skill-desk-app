"""Keep text I/O portable on non-UTF-8 systems."""
import ast
from pathlib import Path
import unittest


class EncodingTests(unittest.TestCase):
    def test_runtime_text_io_names_encoding(self):
        omissions = []
        for path in (Path(__file__).resolve().parents[1]/'src/skilldesk').rglob('*.py'):
            for node in ast.walk(ast.parse(path.read_bytes())):
                if not isinstance(node, ast.Call):
                    continue
                name = getattr(node.func, 'attr', getattr(node.func, 'id', ''))
                kwargs = {arg.arg:arg.value for arg in node.keywords}
                if name not in ('open', 'read_text', 'write_text') or 'encoding' in kwargs:
                    continue
                if name == 'open':
                    if ast.unparse(node.func) == 'os.open':
                        continue
                    index = int(isinstance(node.func, ast.Name))
                    mode = kwargs.get('mode', node.args[index] if len(node.args)>index else None)
                    if 'b' in str(getattr(mode, 'value', '')):
                        continue
                omissions.append(f'{path.name} line {node.lineno}')
        self.assertFalse(omissions, omissions)
