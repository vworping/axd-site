"""Render the archived About documents for the website's toolbar-free reader.

Requires Poppler, Pillow, pypdf, and pdfplumber. Originals stay outside site/assets.
Run from any directory after exporting ps326-poster.pptx to ps326-poster.pdf.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import hashlib
import json
import subprocess

from PIL import Image
import pdfplumber
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / 'documents/about'
OUTPUT = ROOT / 'site/assets/images/about-documents'
DOCUMENTS = [
    dict(id='cv', collection='cv', title='Andre Weiss', label='Curriculum vitae',
         detail='Education, research, and experience.', file='andre-weiss-cv.pdf', size=2600),
    dict(id='conformity', collection='research',
         title='Conformity and Its Impact on Purchasing Decisions on Social Media',
         label='Research poster', detail='PS 326 · Boston University',
         file='ps326-poster.pdf', size=4800),
    dict(id='procedure-extraction', collection='research',
         title='Large language models for zero-shot procedure extraction in orthopedic surgery: a comparative evaluation',
         label='Research paper', detail='Scientific Reports · 2026 · Article in press',
         file='orthopedic-procedure-extraction.pdf', size=2600),
    dict(id='abct', collection='research',
         title='Facial Expressions in Video Journaling and their Associations with Symptoms of Depression',
         label='Symposium presentation', detail='2024 ABCT Student SIG Research Symposium · Boston University',
         file='abct-presentation.pdf', size=2000,
         image_descriptions={4: 'A grid of photographs compares a neutral face with individual facial action units.'}),
    dict(id='converse-certificate', collection='converse', title='Certificate for Converse All Star Participation',
         label='Certificate', detail='', file='converse-certificate.pdf', size=2000),
    dict(id='when-we-see-each-other', collection='art-projects', title='When We See Each Other',
         label='Photo posters · 2021', detail='Urbano Project · Sam Richardson',
         file='graphic-design/when-we-see-each-other/posters.pdf', size=2400,
         page_text=[f'{name} holds a camera in the Youth Photographers: Shooting During COVID-19 series.' for name in
                    ['Andre Weiss', 'Jackie Tran', 'Karen Dong', 'Will Hu', 'Regina Chiem']]),
    dict(id='care-matters', collection='art-projects', title='Care Matters: Media Tools for Urban Kinship',
         label='Poster & type design · 2021', detail='Urbano Project · Mark Anthony Hernández Motaghy',
         file='graphic-design/care-matters/poster.pdf', size=2400,
         page_text=['Two black-and-white portraits with QR codes frame a quotation about gentrification and cultural survival.']),
    dict(id='chapters-of-choice', collection='art-projects', title='Chapters of Choice',
         label='Autobiographical comic · 2025', detail='Urbano Project · Maria Fong',
         file='graphic-design/chapters-of-choice.pdf', size=2100,
         page_text=['Snaps of Life. A drawn figure looks down at a camera.',
                    'Autumn. A self-portrait and a thought bubble over an outdoor photograph.',
                    'ICA. An illustrated camera frames the view from the museum.',
                    'Me. A drawing overlays a photograph of two framed portraits.',
                    'Friends. An illustrated moment among the trees.',
                    'Mysticism. A photographer at work above a row of houses.',
                    'Foreboding. A figure reflects on what comes next.',
                    'Back cover. A collage of photographic portraits.']),
]


def readable_text(page, document_id):
    text = page.extract_text().replace('\x00', '')
    if document_id == 'cv':
        for icon, label in {
            '♂¶ap-¶arker-alt': 'Location:', '♂phone-alt': 'Phone:',
            '/linkedin-in': 'LinkedIn:', '/gl⌢be': 'Website:',
            '/github': 'GitHub:', '♂language': 'Languages:', '✉': 'Email:',
        }.items():
            text = text.replace(icon, label)
    return text


def cv_links(source):
    """Match PDF link rectangles to the rendered page, including their printed labels."""
    results = []
    with pdfplumber.open(source) as pdf:
        for page in pdf.pages:
            links = []
            left, top, right, bottom = page.mediabox
            for annotation in page.hyperlinks:
                url = annotation['uri']
                if not url.startswith(('https://', 'http://', 'mailto:', 'tel:')):
                    continue
                x0, y0 = max(left, annotation['x0']), max(top, annotation['top'])
                x1, y1 = min(right, annotation['x1']), min(bottom, annotation['bottom'])
                if x1 <= x0 or y1 <= y0:
                    continue
                label = page.crop((x0, y0, x1, y1), strict=False).extract_text() or url
                bounds = [(x0-left)/(right-left), (y0-top)/(bottom-top),
                          (x1-x0)/(right-left), (y1-y0)/(bottom-top)]
                links.append(dict(url=url, label=label, bounds=[round(v, 6) for v in bounds]))
            results.append(links)
    return results


def main():
    manifest = {'version': 1, 'documents': []}
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('ids', nargs='*', help='Render only these document IDs, e.g. cv')
    ids = parser.parse_args().ids
    if set(ids) - {spec['id'] for spec in DOCUMENTS}:
        parser.error('Unknown document ID')
    destination = ROOT / 'site/assets/data/about-documents.json'
    previous = {doc['id']: doc for doc in json.loads(destination.read_text())['documents']} if ids else {}
    for spec in DOCUMENTS:
        if ids and spec['id'] not in ids and spec['id'] in previous:
            manifest['documents'].append(previous[spec['id']])
            continue
        source = ARCHIVE / spec['file']
        if not source.is_file():
            source = ROOT / '.local-archive/portfolio-maintenance/documents/about' / spec['file']
        reader = PdfReader(source)
        target = OUTPUT / spec['id']
        target.mkdir(parents=True, exist_ok=True)
        entry = {key: spec[key] for key in ['id', 'collection', 'title', 'label', 'detail']}
        entry['pages'] = []
        links = cv_links(source) if spec['id'] == 'cv' else None
        with TemporaryDirectory(prefix='axd-document-') as temporary:
            prefix = Path(temporary) / 'page'
            pages = reader.pages
            subprocess.run(['pdftoppm', '-scale-to', str(spec['size']), '-png', str(source), str(prefix)], check=True)
            rendered = sorted(Path(temporary).glob('page-*.png'))
            assert len(rendered) == len(pages), f'Missing pages in {source.name}'
            for number, (page, png) in enumerate(zip(pages, rendered), 1):
                with Image.open(png) as image:
                    # Hash the rendered content so a replacement CV also refreshes caches.
                    stamp = hashlib.sha256(png.read_bytes()).hexdigest()[:10]
                    filename = f'page-{number:02}-{stamp}.webp'
                    image.convert('RGB').save(target / filename, 'WEBP', quality=94, method=6)
                    entry['pages'].append(dict(src=f'/assets/images/about-documents/{spec["id"]}/{filename}',
                                              width=image.width, height=image.height,
                                              text=spec['page_text'][number - 1] if 'page_text' in spec else
                                              spec.get('image_descriptions', {}).get(number) or readable_text(page, spec['id'])))
                    if links and links[number - 1]:
                        entry['pages'][-1]['links'] = links[number - 1]
                    if number == 1:
                        image.thumbnail((600, 600))
                        thumbnail = f'cover-{stamp}.webp'
                        image.convert('RGB').save(target / thumbnail, 'WEBP', quality=88, method=6)
                        entry['cover'] = f'/assets/images/about-documents/{spec["id"]}/{thumbnail}'
        manifest['documents'].append(entry)
        print(f'{spec["id"]}: {len(entry["pages"])} pages', flush=True)
    destination.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')


if __name__ == '__main__':
    main()
