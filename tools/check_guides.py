"""After building, run python3 tools/check_guides.py http://127.0.0.1:8000
Pass the production origin after release to detect stale caches or SPA fallback.
"""
from html.parser import HTMLParser
import sys
from urllib.parse import urljoin, urlsplit
from urllib.request import urlopen
import xml.etree.ElementTree as ET

from build_guides import LANGS, ORIGIN, ROOT, SLUGS, path, read_tokens, render
from build_faq import faq_path, render_faq, render_llms
from build_pages import SLUGS as PAGE_SLUGS, context as page_context, page_path, render_page


class Page(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.links, self.ids, self.assets = set(), set(), set()
        self.canonical, self.alternates = [], []
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        href = attrs.get('href')
        if 'id' in attrs:
            self.ids.add(attrs['id'])
        if tag == 'a' and href:
            self.links.add(href)
        if tag == 'link':
            if attrs.get('rel') == 'canonical':
                self.canonical.append(href)
            if attrs.get('rel') == 'alternate':
                self.alternates.append((attrs.get('hreflang'), href))
            if attrs.get('rel') in ('stylesheet', 'icon'):
                self.assets.add(href)
        if tag == 'img':
            self.assets.add(attrs['src'])


def check(origin):
    def get(route, types):
        with urlopen(origin + route, timeout=25) as response:
            assert response.status == 200 and response.url == origin + route, route
            assert response.headers.get_content_type() in types, (route, response.headers)
            if response.headers.get('X-Robots-Tag'):
                print(route, 'review X-Robots-Tag:', response.headers.get_all('X-Robots-Tag'))
            return response.read()

    robots = get('/robots.txt', ['text/plain']).decode()
    routes = {path(l, k): (l, k) for l in LANGS for k in SLUGS}
    extra = [faq_path(l) for l in LANGS] + [page_path(l, k) for l in LANGS for k in PAGE_SLUGS]  # build_faq.py + build_pages.py
    for route, paths in [('/sitemap.xml', ['/'] + list(routes) + extra), ('/play/sitemap.xml', ['/play/'])]:
        assert 'Sitemap: ' + ORIGIN + route in robots.splitlines(), route
        xml = ET.fromstring(get(route, ['application/xml', 'text/xml']))
        locs = [e.text for e in xml.iter('{http://www.sitemaps.org/schemas/sitemap/0.9}loc')]
        assert sorted(locs) == sorted(ORIGIN + r for r in paths), locs
    home = Page(get('/', ['text/html']).decode())
    # Guides are public through the sitemap, with no link in the SPA shell.
    for link in home.links:
        target = urlsplit(urljoin(origin + '/', link))
        if target.netloc in (urlsplit(origin).netloc, urlsplit(ORIGIN).netloc):
            assert not (target.path.rstrip('/') + '/').startswith('/reference/'), link
    tokens = read_tokens()
    pages, assets = {}, set()
    for route, (lang, topic) in routes.items():
        html = get(route, ['text/html']).decode()
        assert html == render(lang, topic, tokens), route + ' differs from build'
        assert html.count('<h1>') == 1 and '<script' not in html, route
        page = pages[route] = Page(html)
        assert page.canonical == [ORIGIN + route], route
        assert sorted(page.alternates) == sorted((t, ORIGIN + path(l, topic)) for l,t in LANGS.items())
        assert all(path(l, topic) in page.links for l in LANGS), route
        assets.update(page.assets)
    # FAQ pages and llms.txt (tools/build_faq.py): same rules, and they link into the app with /#/ routes.
    for lang, tag in LANGS.items():
        route = faq_path(lang)
        html = get(route, ['text/html']).decode()
        assert html == render_faq(lang), route + ' differs from build'
        assert html.count('<h1>') == 1 and '<script' not in html, route
        page = Page(html)
        assert page.canonical == [ORIGIN + route], route
        assert sorted(page.alternates) == sorted((t, ORIGIN + faq_path(l)) for l,t in LANGS.items())
        assert all(faq_path(l) in page.links for l in LANGS), route
        for href in page.links:
            u = urlsplit(href)
            assert u.scheme == 'https' or u.path == '/' or u.path in pages or (not u.path and u.fragment in page.ids) or u.path in extra, href
        assets.update(page.assets)
    assert get('/llms.txt', ['text/plain']).decode() == render_llms(), '/llms.txt differs from build'
    # Explainer pages (tools/build_pages.py): same rules as the FAQ pages.
    ctx = page_context()
    for lang in LANGS:
        for topic in PAGE_SLUGS:
            route = page_path(lang, topic)
            html = get(route, ['text/html']).decode()
            assert html == render_page(lang, topic, ctx), route + ' differs from build'
            assert html.count('<h1>') == 1 and '<script' not in html, route
            page = Page(html)
            assert page.canonical == [ORIGIN + route], route
            assert sorted(page.alternates) == sorted((t, ORIGIN + page_path(l, topic)) for l,t in LANGS.items())
            assert all(page_path(l, topic) in page.links for l in LANGS), route
            for href in page.links:
                u = urlsplit(href)
                assert u.scheme == 'https' or u.path == '/' or u.path in pages or (not u.path and u.fragment in page.ids) or u.path in extra, href
            assets.update(page.assets)
    for route, page in pages.items():
        for href in page.links:
            u = urlsplit(href)
            if u.scheme == 'https' or href in ('/', '/#/wallet', '/#/scan') or u.path in extra:
                continue
            dest = pages[u.path or route]
            assert not u.fragment or u.fragment in dest.ids, href
    for href in assets:
        data = get(href, ['image/png', 'image/svg+xml', 'text/css'])
        assert data == (ROOT / urlsplit(href).path.lstrip('/')).read_bytes(), href
    print('OK: 6 guide pages, 2 FAQ pages, %d explainer pages, llms.txt, links, assets, sitemap entries and robots sitemap declarations' % (len(PAGE_SLUGS) * len(LANGS)))


if __name__ == '__main__':
    check(sys.argv[1].rstrip('/'))
