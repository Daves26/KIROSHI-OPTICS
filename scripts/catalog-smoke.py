#!/usr/bin/env python3
"""Chromium smoke test for the built catalog with offline fixtures only.

After npm ci: install Python Playwright and run `python -m playwright install chromium`.
Then run `python scripts/catalog-smoke.py` (optional --chromium PATH).
A throwaway build uses a fake token, never a real account. The script never
starts the player or contacts providers, and does not test the service worker.
"""
import argparse
import json
import re
import subprocess
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from os import environ
from shutil import which
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FIXTURE_TOKEN = 'catalog-smoke-fixture-only'
QUERY = 'Fixture'
MOVIE = {
    'id': 101, 'media_type': 'movie', 'title': 'Fixture Movie',
    'poster_path': '/fixture-movie.svg', 'backdrop_path': '/fixture-backdrop.svg',
    'overview': 'A fictional film for the catalog smoke test.',
    'release_date': '2021-01-02', 'vote_average': 7.5, 'runtime': 112,
    'genres': [{'id': 1, 'name': 'Adventure'}],
}
SERIES = {
    'id': 101, 'media_type': 'tv', 'name': 'Fixture Series',
    'poster_path': '/fixture-series.svg', 'backdrop_path': '/fixture-series-backdrop.svg',
    'first_air_date': '2023-04-08', 'vote_average': 8.2,
}
ANIME = {
    'id': 201, 'title': {'english': 'Fixture Anime', 'romaji': 'Fixture Anime'},
    'coverImage': {'large': 'https://image.tmdb.org/t/p/w342/fixture-anime.svg'},
    'seasonYear': 2024, 'format': 'TV', 'episodes': 8, 'averageScore': 76, 'genres': ['Adventure'],
}
IMAGE = '<svg xmlns="http://www.w3.org/2000/svg" width="192" height="108"><path fill="#36294c" d="M0 0H192V108H0z"/></svg>'
CORS = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'Authorization,Content-Type',
}

def listing(*items):
    return {'page': 1, 'total_pages': 1, 'total_results': len(items), 'results': list(items)}

def tmdb(path, query):
    if path == '/3/search/multi':
        assert query.get('query') == [QUERY]
        return listing(MOVIE, SERIES)
    if path == '/3/movie/101':
        return MOVIE
    if path == '/3/movie/101/credits':
        return {'cast': [{'name': 'Fixture Actor', 'character': 'Explorer'}]}
    if path == '/3/movie/101/similar':
        return listing()
    if path in ('/3/movie/popular', '/3/movie/top_rated', '/3/discover/movie'):
        return listing(MOVIE)
    if path == '/3/tv/top_rated':
        return listing(SERIES)
    if path == '/3/trending/all/day':
        return listing(MOVIE, SERIES)
    raise ValueError(f'Unhandled TMDB path: {path}')

def drive_catalog(browser, origin, width, height):
    mobile = width < 600
    context = browser.new_context(
        viewport={'width': width, 'height': height},
        reduced_motion='reduce', service_workers='block', has_touch=mobile, is_mobile=mobile,
    )
    unexpected, page_errors, fixture_calls = [], [], []

    def handle(route):
        request = route.request
        url = urlsplit(request.url)
        request_origin = f'{url.scheme}://{url.netloc}'
        if request_origin == origin:
            route.continue_()
            return
        try:
            if url.netloc in ('api.themoviedb.org', 'graphql.anilist.co') and request.method == 'OPTIONS':
                route.fulfill(status=204, headers=CORS)
                return
            if url.netloc == 'api.themoviedb.org':
                assert request.headers.get('authorization') == f'Bearer {FIXTURE_TOKEN}'
                payload = tmdb(url.path, parse_qs(url.query))
                fixture_calls.append(url.path)
            elif url.netloc == 'graphql.anilist.co':
                body = request.post_data_json
                assert request.method == 'POST' and 'Page(' in body['query']
                term = body['variables'].get('search')
                assert term in (None, QUERY)
                fixture_calls.append('anime-search' if term else 'anime-shelf')
                payload = {'data': {'Page': {
                    'media': [ANIME],
                    'pageInfo': {'total': 1, 'currentPage': 1, 'lastPage': 1, 'hasNextPage': False},
                }}}
            elif url.netloc == 'image.tmdb.org' and url.path.rsplit('/', 1)[-1].startswith('fixture-'):
                route.fulfill(content_type='image/svg+xml', headers=CORS, body=IMAGE)
                return
            else:
                raise ValueError(f'Blocked unknown request: {request.method} {url.netloc}{url.path}')
            route.fulfill(content_type='application/json', headers=CORS, body=json.dumps(payload))
        except (ValueError, AssertionError, KeyError, TypeError) as error:
            unexpected.append(str(error) or f'Invalid fixture request: {request.method} {url.netloc}{url.path}')
            route.abort()

    # A single route intercepts every declared request before the first navigation.
    context.route('**/*', handle)
    page = context.new_page()
    page.set_default_timeout(5000)
    page.on('pageerror', lambda error: page_errors.append(str(error)))
    try:
        page.goto(f'{origin}/')
        home, detail = page.locator('#homeView'), page.locator('#detailView')
        expect(home).to_be_visible()
        expect(home.locator('#heroDetails')).to_be_visible()
        shelf = home.get_by_role('group', name='Popular Movies', exact=True)
        card = shelf.get_by_role('link', name='View Fixture Movie')
        card.tap() if mobile else card.press('Enter')
        expect(detail.get_by_role('heading', name='Fixture Movie', exact=True)).to_be_visible()
        expect(page).to_have_url(re.compile(r'#/movie/101$'))
        expect(page.locator('#backToHome')).to_be_focused()

        save = detail.get_by_role('button', name='Save — Fixture Movie')
        save.tap() if mobile else save.press('Enter')
        expect(detail.get_by_role('button', name='Saved — Fixture Movie')).to_have_attribute('aria-pressed', 'true')
        detail.get_by_role('button', name='Back', exact=True).press('Enter')
        expect(home).to_be_visible()
        expect(card).to_be_focused()

        # A movie may appear in more than one collection. Browser Back must
        # return to the activated copy, not the first matching URL on Home.
        trending = home.get_by_role('group', name='Trending Now', exact=True)
        trending.scroll_into_view_if_needed()
        second_copy = trending.get_by_role('link', name='View Fixture Movie')
        second_copy.tap() if mobile else second_copy.press('Enter')
        expect(detail.get_by_role('heading', name='Fixture Movie', exact=True)).to_be_visible()
        page.go_back()
        expect(second_copy).to_be_focused()
        expect(second_copy).to_be_in_viewport()

        search = page.locator('#searchInput')
        search.fill(QUERY)
        expect(page).to_have_url(re.compile(r'#/search/Fixture$'))
        results = page.locator('#resultsGrid')
        for title in ('Fixture Movie', 'Fixture Series', 'Fixture Anime'):
            expect(results.get_by_role('link', name=f'View {title}')).to_be_visible()
        expect(results.get_by_role('button', name='Watchlist — Fixture Movie')).to_have_attribute('aria-pressed', 'true')
        search_copy = results.get_by_role('link', name='View Fixture Movie')
        search_copy.tap() if mobile else search_copy.press('Enter')
        expect(detail.get_by_role('heading', name='Fixture Movie', exact=True)).to_be_visible()
        detail.get_by_role('button', name='Back', exact=True).click()
        expect(search_copy).to_be_focused()
        expect(page).to_have_url(re.compile(r'#/search/Fixture$'))
        save_series = results.get_by_role('button', name='Watchlist — Fixture Series')
        if mobile:
            save_series.tap()
        else:
            results.get_by_role('link', name='View Fixture Series').hover()
            save_series.click()

        # Same numeric ID, different media type: the watchlist must keep both.
        page.locator('#mobileNavFavs' if mobile else '#favsBtn').click()
        watchlist = page.locator('#favsView')
        expect(watchlist).to_be_visible()
        for title in ('Fixture Movie', 'Fixture Series'):
            expect(watchlist.get_by_role('link', name=f'View {title}')).to_be_visible()
        expect(watchlist.get_by_role('link', name='View Fixture Anime')).to_have_count(0)
        saved_copy = watchlist.get_by_role('link', name='View Fixture Movie')
        saved_copy.tap() if mobile else saved_copy.press('Enter')
        expect(detail.get_by_role('heading', name='Fixture Movie', exact=True)).to_be_visible()
        page.go_back()
        # The watchlist recreates its card elements on entry.
        expect(saved_copy).to_be_focused()
        assert {'/3/movie/popular', '/3/movie/101', '/3/search/multi', 'anime-search'}.issubset(fixture_calls)
        # The global skip link moves keyboard focus, not the hash-router location.
        url, history_size = page.url, page.evaluate('history.length')
        page.get_by_role('link', name='Skip to content', exact=True).press('Enter')
        expect(page.locator('#mainContent')).to_be_focused()
        assert page.url == url and page.evaluate('history.length') == history_size, (page.url, url)
        page.keyboard.press('Tab')
        expect(watchlist.get_by_role('button', name='Back', exact=True)).to_be_focused()
        fixture_calls.clear()
        page.reload()
        expect(watchlist).to_be_visible()
        # Direct visits to a local watchlist must not request the home page.
        assert not fixture_calls, fixture_calls
        watchlist.get_by_role('button', name='Remove Fixture Movie from watchlist').press('Enter')
        expect(watchlist.get_by_role('link', name='View Fixture Movie')).to_have_count(0)
        expect(watchlist.get_by_role('link', name='View Fixture Series')).to_be_visible()
        expect(page.locator('#playerView')).to_be_hidden()
        expect(page.locator('#playerFrame[src]')).to_have_count(0)
        watchlist.get_by_role('button', name='Back', exact=True).press('Enter')
        expect(results.get_by_role('link', name='View Fixture Anime')).to_be_visible()
        assert '/3/movie/popular' not in fixture_calls
        page.locator('#logoBtn').click()
        expect(card).to_be_visible()
        print(f'PASS {width}×{height}: Return focus from shelves, search and watchlist; TMDB/AniList search; watchlist save, reload and remove.')
    finally:
        context.close()
        assert not unexpected, unexpected
        assert not page_errors, page_errors

class LocalSite(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chromium', help='Use the given Chromium executable instead of Playwright’s bundled one.')
    args = parser.parse_args()
    with TemporaryDirectory(prefix='kiroshi-catalog-smoke-') as build:
        subprocess.run(
            [which('npm') or 'npm', 'run', 'build', '--', '--outDir', build, '--emptyOutDir'],
            cwd=ROOT, env={**environ, 'VITE_TMDB_ACCESS_TOKEN': FIXTURE_TOKEN}, check=True,
        )
        with ThreadingHTTPServer(('127.0.0.1', 0), partial(LocalSite, directory=build)) as server, sync_playwright() as pw:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            origin = f'http://127.0.0.1:{server.server_port}'
            browser = pw.chromium.launch(
                executable_path=args.chromium,
                args=['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
            )
            try:
                for viewport in ((1440, 900), (390, 844)):
                    drive_catalog(browser, origin, *viewport)
            finally:
                browser.close()
                server.shutdown()
