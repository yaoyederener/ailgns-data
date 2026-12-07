"""After building, run python3 tools/check_guides.py http://127.0.0.1:8000
Pass the production origin after release to detect stale caches or SPA fallback.
"""
from html.parser import HTMLParser
import json
import sys
from urllib.parse import urljoin, urlsplit
from urllib.request import urlopen
import xml.etree.ElementTree as ET

from build_guides import LANGS, ORIGIN, ROOT, SLUGS, path, read_tokens, render, strip_geo_jsonld
from build_faq import faq_path, render_faq, render_llms
from build_pages import SLUGS as PAGE_SLUGS, context as page_context, page_path, render_page
from build_topics import LANGUAGES, TOPICS, new_routes, render_topic, topic_path


class Page(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.links, self.ids, self.assets = set(), set(), set()
        self.canonical, self.alternates = [], []
        self.lang = None
        self.passages = set()
        self.sections = []
        self.heading = ''
        self.capture = None
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        href = attrs.get('href')
        if tag == 'section':
            self.sections.append(attrs.get('id'))
        if tag in ('h1', 'h3', 'p'):
            self.capture = []
        elif tag == 'br' and self.capture is not None:
            self.capture.append(' ')
        if tag == 'html':
            self.lang = attrs.get('lang')
        if 'id' in attrs:
            self.ids.add(attrs['id'])
        if tag == 'a' and href:
            self.links.add(href)
        if tag == 'link':
            if attrs.get('rel') == 'canonical':
                self.canonical.append(href)
            if attrs.get('rel') == 'alternate' and attrs.get('hreflang'):
                self.alternates.append((attrs.get('hreflang'), href))
            if attrs.get('rel') in ('stylesheet', 'icon'):
                self.assets.add(href)
        if tag == 'img':
            self.assets.add(attrs['src'])

    def handle_data(self, data):
        if self.capture is not None:
            self.capture.append(data)

    def handle_endtag(self, tag):
        if tag == 'section':
            self.sections.pop()
        if tag not in ('h1', 'h3', 'p') or self.capture is None:
            return
        value = ' '.join(''.join(self.capture).split())
        self.capture = None
        if tag in ('h1', 'h3'):
            self.heading = value
        elif self.heading:
            for anchor in ['', *filter(None, self.sections)]:
                self.passages.add((anchor, self.heading, value))
            self.heading = ''


def check(origin):
    def get(route, types):
        with urlopen(origin + route, timeout=25) as response:
            assert response.status == 200 and response.url == origin + route, route
            assert response.headers.get_content_type() in types, (route, response.headers)
            if response.headers.get('X-Robots-Tag'):
                print(route, 'review X-Robots-Tag:', response.headers.get_all('X-Robots-Tag'))
            return response.read()

    robots = get('/robots.txt', ['text/plain']).decode()
    # Render every expected page from the same build inputs. Compare the served
    # document with that rendering to detect a stale deployment or SPA fallback.
    tokens = read_tokens()
    context = page_context()
    expected = {}
    for lang in LANGS:
        for key in SLUGS:
            expected[path(lang, key)] = render(lang, key, tokens)
        expected[faq_path(lang)] = render_faq(lang)
        for key in PAGE_SLUGS:
            expected[page_path(lang, key)] = render_page(lang, key, context)
    for lang, slug in new_routes():
        expected[topic_path(lang, slug)] = render_topic(lang, slug)

    for route, paths in [('/sitemap.xml', ['/', *expected]), ('/play/sitemap.xml', ['/play/'])]:
        assert 'Sitemap: ' + ORIGIN + route in robots.splitlines(), route
        xml = ET.fromstring(get(route, ['application/xml', 'text/xml']))
        locs = [e.text for e in xml.iter('{http://www.sitemaps.org/schemas/sitemap/0.9}loc')]
        if route == '/play/sitemap.xml':
            assert ORIGIN + '/play/' in locs and len(locs) >= 1, locs
        else:
            assert sorted(locs) == sorted(ORIGIN + r for r in paths), locs
    llms = get('/llms.txt', ['text/plain']).decode()
    assert llms == render_llms(), '/llms.txt differs from build'
    home = Page(get('/', ['text/html']).decode())
    for link in home.links:
        target = urlsplit(urljoin(origin + '/', link))
        if target.netloc in (urlsplit(origin).netloc, urlsplit(ORIGIN).netloc):
            assert not (target.path.rstrip('/') + '/').startswith('/reference/'), link

    pages, assets = {}, set()
    for route, expected_html in expected.items():
        html = strip_geo_jsonld(get(route, ['text/html']).decode())
        assert html == expected_html, route + ' differs from build'
        assert html.count('<h1>') == 1 and '<script' not in html, route
        page = pages[route] = Page(html)
        assert page.canonical == [ORIGIN + route], route
        _, lang, *tail = route.strip('/').split('/')
        slug = '/'.join(tail)
        assert page.lang == LANGUAGES[lang], route
        locales = LANGUAGES if not slug or slug in TOPICS else LANGS
        siblings = {tag: topic_path(code, slug) for code, tag in locales.items()}
        assert sorted(page.alternates) == sorted((tag, ORIGIN + url) for tag, url in siblings.items()), route
        assert set(siblings.values()) <= page.links, route
        assert f']({ORIGIN}{route})' in llms, f'{route} missing from llms.txt'
        assets.update(page.assets)

    # Verify each published answer against the visible question and its following
    # paragraph at the cited URL. Copy in a meta tag cannot satisfy this check.
    def check_passage(url, lang, question, answer):
        target = urlsplit(url)
        assert target.scheme == 'https' and target.netloc == urlsplit(ORIGIN).netloc and not target.query, url
        page = pages[target.path]
        assert page.lang == LANGUAGES[lang], url
        pair = (target.fragment, ' '.join(question.split()), ' '.join(answer.split()))
        assert pair in page.passages, (url, question)

    guides = json.loads(get('/ai-index.json', ['application/json']))['guides']
    bank = json.loads(get('/aeo-answers.json', ['application/json']))
    directories = {topic_path(lang) for lang in LANGUAGES}
    faq_indexes = {faq_path(lang) for lang in LANGS}
    article_urls = {ORIGIN + route for route in pages.keys() - directories - faq_indexes}
    assert {guide['url'] for guide in guides} == article_urls
    for guide in guides:
        check_passage(guide['url'], guide['lang'], guide['title'], guide['summary'])
    for row in bank['answers']:
        check_passage(row['source_url'], row['lang'], row['question'], row['direct_answer'])
    primary = {(row['source_url'], row['question']) for row in bank['answers']}
    assert all((guide['url'], guide['title']) in primary for guide in guides)
    assert bank['total_answers'] == len(bank['answers'])

    for lang in LANGUAGES:
        directory = pages[topic_path(lang)]
        assert all(topic_path(lang, slug) in directory.links for slug in TOPICS), lang
    for route, page in pages.items():
        for href in page.links:
            target = urlsplit(urljoin(ORIGIN + route, href))
            assert target.scheme == 'https', (route, href)
            if target.netloc != urlsplit(ORIGIN).netloc or target.path == '/':
                continue
            if target.path.startswith('/reference/'):
                assert target.path in pages, (route, href)
                assert not target.fragment or target.fragment in pages[target.path].ids, (route, href)
            elif href.startswith('/'):
                assert (ROOT / target.path.lstrip('/')).is_file(), (route, href)
    for href in assets:
        data = get(href, ['image/png', 'image/svg+xml', 'text/css'])
        assert data == (ROOT / urlsplit(href).path.lstrip('/')).read_bytes(), href
    print(f'OK: {len(pages)} reference pages, 4 language directories, canonical and alternate links, '
          f'assets, llms.txt, sitemap entries, robots sitemap declarations and {bank["total_answers"]} AEO answers')


if __name__ == '__main__':
    check(sys.argv[1].rstrip('/'))
