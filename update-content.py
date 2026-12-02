#!/usr/bin/env python3
"""Обновляет локальный комплект изображений после изменений в папке content."""
from pathlib import Path
import base64
import json

root = Path(__file__).resolve().parent
content = root / 'content'
files = sorted((content / 'slides').glob('*/*.png'))
data = {
    path.relative_to(content).as_posix(): 'data:image/png;base64,' + base64.b64encode(path.read_bytes()).decode('ascii')
    for path in files
}
(root / 'js' / 'content.js').write_text(
    '// Создано скриптом update-content.py. Изображения для запуска через file://.\n'
    + 'const SLIDER_CONTENT = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n',
    encoding='utf-8',
)
print(f'Готово: сохранено {len(files)} изображений в js/content.js')
