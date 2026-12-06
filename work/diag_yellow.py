import zipfile
import re
import os
from collections import Counter

qc_dir = r"C:\Users\adminchen\Desktop\qc"
key = "\u903b\u8f91\u9519\u8bef\u6c47\u603b"
target = None
for f in os.listdir(qc_dir):
    if f.startswith("~$"):
        continue
    if key in f and f.endswith(".xlsx"):
        target = os.path.join(qc_dir, f)
        break

z = zipfile.ZipFile(target)
styles = z.read("xl/styles.xml").decode("utf-8")
fill_pat = re.compile(r"<fill>.*?</fill>", re.S)
for i, m in enumerate(fill_pat.finditer(styles)):
    snippet = m.group(0)[:160]
    if "FFFF00" in snippet or "fff00" in snippet.lower():
        print("fill index", i, "->", snippet)

sheet_name = [
    n for n in z.namelist() if re.match(r"xl/worksheets/sheet\d+\.xml", n)
][0]
content = z.read(sheet_name).decode("utf-8")
style_counter = Counter()
examples = {}
for m in re.finditer(r'<c r="([A-Z]+\d+)"[^>]*s="(\d+)"', content):
    coord, s = m.group(1), int(m.group(2))
    style_counter[s] += 1
    if s not in examples:
        examples[s] = coord
print("style ids in sheet:", style_counter.most_common(40))
print("example coords:", examples)
