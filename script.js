document.addEventListener('DOMContentLoaded', function() {
    const currentYear = document.getElementById('current-year');
    if (currentYear) {
        currentYear.textContent = new Date().getFullYear();
    }

    const lastUpdated = document.getElementById('last-updated');
    if (lastUpdated) {
        const d = new Date(document.lastModified);
        lastUpdated.textContent = d.getFullYear() + '-' +
            String(d.getMonth() + 1).padStart(2, '0') + '-' +
            String(d.getDate()).padStart(2, '0');
    }

    setupNavHighlight();
    const copyBio = document.getElementById('copy-bio');
    copyBio?.addEventListener('click', async () => {
        const paragraphs = document.querySelectorAll('.biography p');
        try {
            await navigator.clipboard.writeText(Array.from(paragraphs, p => p.innerText).join('\n\n'));
            copyBio.dataset.status = '简介已复制';
        } catch {
            copyBio.dataset.status = '复制失败，请手动选择简介';
        }
        setTimeout(() => delete copyBio.dataset.status, 2000);
    });
    makeAllLinksOpenInNewTab();
    setupLinkObserver();
    initThemeToggle();
    loadSiteViews();
    loadScholarStats();

    const initialHash = location.hash;
    const sectionsReady = Promise.all([loadNews(), loadHonors(), loadPublications(), document.fonts.ready]);
    // The async lists change the position of deep links below the profile.
    if (['#research', '#honors', '#contact'].includes(initialHash)) {
        sectionsReady.then(() => {
            if (location.hash === initialHash) {
                document.getElementById(initialHash.slice(1))?.scrollIntoView({ behavior: 'instant' });
            }
        });
    }
});

function loadSiteViews() {
    if (location.hostname === 'hewq77.github.io') {
        const counter = document.createElement('script');
        counter.src = 'https://busuanzi.ibruce.info/busuanzi/2.3/busuanzi.pure.mini.js';
        document.head.appendChild(counter);
        return;
    }

    // Keep preview traffic separate from the public site total.
    const value = document.getElementById('busuanzi_value_site_pv');
    try {
        const views = Number(localStorage.getItem('previewPageViews')) + 1;
        localStorage.setItem('previewPageViews', views);
        if (value) {
            value.textContent = views.toLocaleString('en-US');
            value.parentElement.title = 'Local preview only';
        }
    } catch {
        // Leave the counter hidden if browser storage is unavailable.
    }
}

// ==================== Theme Toggle ====================
function initThemeToggle() {
    const toggleBtns = document.querySelectorAll('#theme-toggle, #theme-toggle-mobile');
    let savedTheme = document.documentElement.dataset.theme || 'light';
    try {
        savedTheme = localStorage.getItem('theme') || savedTheme;
    } catch (e) {}

    function applyTheme(theme) {
        const isDark = theme === 'dark';
        document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
        toggleBtns.forEach(btn => {
            const label = isDark ? 'Switch to light theme' : 'Switch to dark theme';
            btn.setAttribute('aria-label', label);
            btn.setAttribute('aria-pressed', String(isDark));
            btn.title = label;
        });
    }

    applyTheme(savedTheme);
    toggleBtns.forEach(btn => {
        btn.addEventListener('click', function() {
            const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
            applyTheme(theme);
            try {
                localStorage.setItem('theme', theme);
            } catch (e) {}
        });
    });
}

// ==================== Google Scholar Citations ====================
function loadScholarStats() {
    const badgeEl = document.getElementById('scholar-badge-citations');
    const citationsEl = badgeEl ? badgeEl.querySelector('.scholar-badge-value') : null;

    if (!badgeEl || !citationsEl) return;

    const scholarId = badgeEl.dataset.scholarId || 'tMZ30p8AAAAJ';
    const fallbackCitations = parseCitationNumber(badgeEl.dataset.fallbackCitations || citationsEl.textContent);
    const fallbackUpdated = badgeEl.dataset.fallbackUpdated || '';
    let hasDisplayedValue = renderScholarCitations(citationsEl, fallbackCitations, {
        updated: fallbackUpdated,
        source: 'Cached Google Scholar'
    });

    const storedStats = getStoredScholarStats(scholarId);
    if (storedStats && Date.parse(storedStats.updated) > Date.parse(fallbackUpdated)) {
        hasDisplayedValue = renderScholarCitations(citationsEl, storedStats, {
            updated: storedStats.updated,
            source: storedStats.source || 'Cached Google Scholar'
        }) || hasDisplayedValue;
    }

    if (!hasDisplayedValue) {
        citationsEl.classList.add('loading');
    }
    badgeEl.setAttribute('aria-busy', 'true');

    fetchLocalScholarStats()
        .then(stats => {
            if (stats && stats.scholarId === scholarId &&
                !(storedStats && Date.parse(storedStats.updated) > Date.parse(stats.updated))) {
                hasDisplayedValue = renderScholarCitations(citationsEl, stats, {
                    updated: stats.updated,
                    source: stats.source || 'Cached Google Scholar'
                }) || hasDisplayedValue;
                storeScholarStats(scholarId, stats);
            }
        })
        .catch(error => {
            console.warn('Scholar cache load failed:', error);
        })
        .finally(() => {
            fetchLiveGoogleScholarCitations(scholarId)
                .then(citations => {
                    const stats = {
                        scholarId,
                        citations,
                        updated: new Date().toISOString(),
                        source: 'Google Scholar'
                    };

                    hasDisplayedValue = renderScholarCitations(citationsEl, stats, {
                        animate: true,
                        updated: stats.updated,
                        source: stats.source
                    }) || hasDisplayedValue;
                    storeScholarStats(scholarId, stats);
                })
                .catch(error => {
                    console.warn('Scholar live refresh failed:', error);
                })
                .finally(() => {
                    badgeEl.removeAttribute('aria-busy');
                    citationsEl.classList.remove('loading');
                    if (!hasDisplayedValue && !hasRenderedScholarValue(citationsEl)) {
                        showScholarError(citationsEl);
                    }
                });
        });
}

function fetchLocalScholarStats() {
    return fetch(getDataPath('scholar-stats.json'), { cache: 'no-store' })
        .then(handleJsonResponse)
        .then(normalizeScholarStats);
}

function fetchLiveGoogleScholarCitations(scholarId) {
    const scholarUrl = 'https://scholar.google.com/citations?user=' + scholarId + '&hl=en';
    const proxies = [
        'https://api.allorigins.win/raw?url=' + encodeURIComponent(scholarUrl),
        'https://corsproxy.io/?' + encodeURIComponent(scholarUrl),
        'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(scholarUrl)
    ];

    return fetchWithFallback(proxies)
        .then(html => {
            const citations = parseScholarCitations(html);
            if (citations === null) {
                throw new Error('Could not parse Google Scholar citations');
            }
            return citations;
        });
}

function fetchWithFallback(urls) {
    return urls.reduce((promise, url) => {
        return promise.catch(() => fetchTextWithTimeout(url, 8000));
    }, Promise.reject());
}

function fetchTextWithTimeout(url, timeoutMs) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    return fetch(url, { signal: controller.signal })
        .then(r => {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.text();
        })
        .finally(() => {
            clearTimeout(timeout);
        });
}

function normalizeScholarStats(data) {
    if (!data) return null;

    const citations = parseCitationNumber(data.citations ?? data.citationCount ?? data.totalCitations);
    if (citations === null) return null;

    return {
        scholarId: data.scholarId || 'tMZ30p8AAAAJ',
        citations,
        updated: data.updated || data.lastUpdated || '',
        source: data.source || 'Cached Google Scholar'
    };
}

function parseCitationNumber(value) {
    const match = String(value ?? '').replace(/,/g, '').match(/\d+/);
    if (!match) return null;

    const parsed = parseInt(match[0], 10);
    return Number.isFinite(parsed) ? parsed : null;
}

function renderScholarCitations(el, statsOrNumber, options = {}) {
    if (!el) return false;

    const stats = typeof statsOrNumber === 'object'
        ? normalizeScholarStats(statsOrNumber)
        : normalizeScholarStats({ citations: statsOrNumber });

    if (!stats) return false;

    el.classList.remove('loading');
    if (options.animate) {
        animateCount(el, stats.citations);
    } else {
        el.textContent = stats.citations.toLocaleString();
    }

    updateScholarTitle(el, {
        updated: options.updated || stats.updated,
        source: options.source || stats.source
    });

    return true;
}

function updateScholarTitle(el, stats = {}) {
    const link = el.closest('.scholar-badge-link');
    if (!link) return;

    const parts = [stats.source || 'Google Scholar citations'];
    if (stats.updated) {
        parts.push('updated ' + formatScholarDate(stats.updated));
    }
    link.title = parts.join(', ');
}

function formatScholarDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return value;
    }
    return date.getFullYear() + '-' +
        String(date.getMonth() + 1).padStart(2, '0') + '-' +
        String(date.getDate()).padStart(2, '0');
}

function hasRenderedScholarValue(el) {
    return parseCitationNumber(el ? el.textContent : '') !== null;
}

function getStoredScholarStats(scholarId) {
    try {
        return normalizeScholarStats(JSON.parse(localStorage.getItem(getScholarStorageKey(scholarId))));
    } catch (e) {
        return null;
    }
}

function storeScholarStats(scholarId, stats) {
    try {
        localStorage.setItem(getScholarStorageKey(scholarId), JSON.stringify(stats));
    } catch (e) {
        // Local storage may be unavailable in private browsing or strict environments.
    }
}

function getScholarStorageKey(scholarId) {
    return 'scholarStats:' + scholarId;
}

function parseScholarCitations(html) {
    try {
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');

        // Method 1: table cells
        const cells = doc.querySelectorAll('#gsc_rsb_st td.gsc_rsb_std');
        if (cells.length >= 1) {
            const val = parseInt(cells[0].textContent.replace(/\D/g, ''), 10);
            if (!isNaN(val)) return val;
        }

        // Method 2: all .gsc_rsb_std cells
        const allCells = doc.querySelectorAll('.gsc_rsb_std');
        if (allCells.length >= 1) {
            const val = parseInt(allCells[0].textContent.replace(/\D/g, ''), 10);
            if (!isNaN(val)) return val;
        }

        // Method 3: regex fallback on raw HTML
        const match = html.match(/Citations<\/a>\s*<\/td>\s*<td[^>]*class="[^"]*gsc_rsb_std[^"]*"[^>]*>(\d[\d,]*)/i);
        if (match) {
            return parseInt(match[1].replace(/,/g, ''), 10);
        }

        // Method 4: broader regex
        const match2 = html.match(/gsc_rsb_std[^>]*>\s*(\d[\d,]*)\s*<\/td>/i);
        if (match2) {
            return parseInt(match2[1].replace(/,/g, ''), 10);
        }
    } catch (e) {
        console.warn('Scholar parse error:', e);
    }
    return null;
}

function animateCount(el, target) {
    if (!el) return;
    el.classList.remove('loading');

    const duration = 800;
    const start = 0;
    const startTime = performance.now();

    function update(currentTime) {
        const elapsed = currentTime - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        el.textContent = Math.round(start + (target - start) * eased).toLocaleString();

        if (progress < 1) {
            requestAnimationFrame(update);
        }
    }

    requestAnimationFrame(update);
}

function showScholarError(citationsEl) {
    if (citationsEl) {
        citationsEl.classList.remove('loading');
        citationsEl.textContent = '-';
    }
}

function setupNavHighlight() {
    const links = Array.from(document.querySelectorAll('.nav-links a[href^="#"]'));
    const sections = links
        .map(link => document.getElementById(link.getAttribute('href').slice(1)))
        .filter(Boolean);
    const backToTop = document.querySelector('.back-to-top');
    const header = document.querySelector('.glass-header');

    const indicator = document.querySelector('.glass-nav-indicator');
    const progress = document.querySelector('.reading-progress');
    const nav = header?.querySelector('.glass-nav');
    let hoveredLink = null;

    function moveIndicator() {
        // Hover previews a destination without changing the current section.
        const link = hoveredLink || nav.querySelector('a:focus-visible') || nav.querySelector('[aria-current]');
        if (!link) return;
        indicator.style.width = link.offsetWidth + 'px';
        indicator.style.transform = 'translateX(' + link.offsetLeft + 'px)';
    }

    for (const link of links) {
        link.addEventListener('pointerenter', event => {
            if (event.pointerType !== 'mouse') return;
            hoveredLink = link;
            moveIndicator();
        });
    }
    nav?.addEventListener('pointerleave', () => {
        hoveredLink = null;
        moveIndicator();
    });
    nav?.addEventListener('focusin', event => {
        if (!event.target.matches(':focus-visible')) return;
        hoveredLink = null;
        moveIndicator();
    });
    nav?.addEventListener('focusout', moveIndicator);

    function update() {
        let current = sections[0];
        sections.forEach(section => {
            if (section.getBoundingClientRect().top <= 140) current = section;
        });
        if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
            // On tall screens the last two anchors can share the same scroll position.
            const target = sections.find(section => '#' + section.id === location.hash);
            current = target && target.getBoundingClientRect().top >= 100 ? target : sections[sections.length - 1];
        }
        links.forEach(link => {
            const active = Boolean(current) && link.getAttribute('href') === '#' + current.id;
            link.classList.toggle('active', active);
            if (active) {
                link.setAttribute('aria-current', 'location');
            } else {
                link.removeAttribute('aria-current');
            }
        });
        if (nav) moveIndicator();
        if (progress) {
            const max = document.documentElement.scrollHeight - innerHeight;
            progress.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, scrollY / max) : 0) + ')';
        }
        header?.classList.toggle('scrolled', window.scrollY > 20);
        if (backToTop) backToTop.classList.toggle('is-visible', window.scrollY > 500);
    }

    let scheduled = false;
    window.addEventListener('scroll', () => {
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => {
            update();
            scheduled = false;
        });
    }, { passive: true });
    window.addEventListener('resize', update);
    window.addEventListener('hashchange', update);
    document.fonts.ready.then(update);
    update();
}

function loadNews() {
    const homeContainer = document.getElementById('news-container');
    const allContainer = document.getElementById('all-news-container');

    if (!homeContainer && !allContainer) {
        return;
    }

    return fetch(getDataPath('news.json'))
        .then(handleJsonResponse)
        .then(items => {
            if (homeContainer) {
                renderNewsItems(items.slice(0, 8), homeContainer);
            }
            if (allContainer) {
                renderNewsItems(items, allContainer);
            }
        })
        .catch(error => {
            console.error('Error loading news data:', error);
        });
}

function loadHonors() {
    const homeContainer = document.getElementById('honors-container');
    const allContainer = document.getElementById('all-honors-container');

    if (!homeContainer && !allContainer) {
        return;
    }

    return fetch(getDataPath('honors.json'))
        .then(handleJsonResponse)
        .then(items => {
            if (homeContainer) {
                renderHonorsItems(items.slice(0, 3), homeContainer);
            }
            if (allContainer) {
                renderHonorsItems(items, allContainer);
            }
        })
        .catch(error => {
            console.error('Error loading honors data:', error);
        });
}

function loadPublications() {
    const featuredContainer = document.getElementById('featured-publications-container');
    const allContainer = document.getElementById('all-publications-container');

    if (!featuredContainer && !allContainer) {
        return;
    }

    return fetch(getDataPath('publications.json'))
        .then(handleJsonResponse)
        .then(publications => {
            if (featuredContainer) {
                const buttons = document.querySelectorAll('[data-publication-filter]');
                const all = publications.filter(pub => pub.showOnHomepage !== false);
                const groups = {
                    selected: all.slice().sort(compareFeaturedPublications).slice(0, 6),
                    all,
                    'first-author': all.filter(pub => pub.isFirstAuthor)
                };
                const count = document.getElementById('publication-count');
                count.textContent = all.length;
                count.parentElement.hidden = false;
                const render = filter => {
                    renderFeaturedPublications(featuredContainer, groups[filter]);
                    buttons.forEach(button => {
                        button.classList.toggle('active', button.dataset.publicationFilter === filter);
                        button.setAttribute('aria-pressed', String(button.dataset.publicationFilter === filter));
                    });
                };
                buttons.forEach(button => {
                    const total = document.createElement('span');
                    total.className = 'tag-count';
                    total.setAttribute('aria-hidden', 'true');
                    total.textContent = groups[button.dataset.publicationFilter].length;
                    button.append(total);
                    button.addEventListener('click', () => render(button.dataset.publicationFilter));
                });
                render('selected');
            }

            if (allContainer) {
                renderAllPublicationsPage(allContainer, publications);
            }
        })
        .catch(error => {
            console.error('Error loading publications data:', error);
            const container = featuredContainer || allContainer;
            if (container) {
                container.innerHTML = '<p>Failed to load publications.</p>';
            }
        })
        .finally(() => {
            const container = featuredContainer || allContainer;
            if (container) container.setAttribute('aria-busy', 'false');
        });
}

function renderFeaturedPublications(container, publications) {
    container.innerHTML = '';

    if (!publications.length) {
        container.innerHTML = '<p>No featured publications available.</p>';
        return;
    }

    const list = document.createElement('ul');
    list.className = 'pub-list-ul';
    publications.slice().sort(compareAllPublications).forEach(pub => list.append(createPublicationItem(pub)));
    container.append(list);
}

function renderAllPublicationsPage(container, publications) {
    const filter = getPublicationFilter();
    const filterIndicator = document.getElementById('filter-indicator');

    let filtered = publications.slice();

    if (filter === 'first-author') {
        filtered = filtered.filter(pub => pub.isFirstAuthor === true);
        if (filterIndicator) {
            filterIndicator.textContent = '(First Author)';
        }
    } else if (filter === 'accepted') {
        filtered = filtered.filter(pub => String(pub.type || '').toLowerCase() === 'accepted');
        if (filterIndicator) {
            filterIndicator.textContent = '(Accepted)';
        }
    } else if (filterIndicator) {
        filterIndicator.textContent = '';
    }

    updateFilterButtons(filter);
    renderAllPublications(container, filtered);
}

function renderAllPublications(container, publications) {
    container.innerHTML = '';

    if (!publications.length) {
        container.innerHTML = '<p class="empty-state">No publications found for this filter.</p>';
        return;
    }

    const grouped = new Map();

    publications
        .slice()
        .sort(compareAllPublications)
        .forEach(pub => {
            const yearLabel = getYearLabel(pub);
            if (!grouped.has(yearLabel)) {
                grouped.set(yearLabel, []);
            }
            grouped.get(yearLabel).push(pub);
        });

    Array.from(grouped.entries()).forEach(([year, items]) => {
        const group = document.createElement('div');
        group.className = 'pub-year-group';

        const header = document.createElement('h3');
        header.className = 'pub-year-header';
        header.textContent = year;
        group.appendChild(header);

        const list = document.createElement('ul');
        list.className = 'pub-list-ul';
        items.forEach(pub => {
            list.appendChild(createPublicationItem(pub));
        });

        group.appendChild(list);
        container.appendChild(group);
    });
}

// CCF 7th edition (2026). The directory abbreviates IEEE TGRS as TGARS.
const ccfRanks = new Map([
    ['IEEE Transactions on Geoscience and Remote Sensing', 'B'],
    ['IEEE Transactions on Neural Networks and Learning Systems', 'B'],
    ['IEEE Transactions on Multimedia', 'A']
]);

function createBibtexButton(url) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pub-link-btn bibtex-copy';
    button.setAttribute('aria-label', 'Copy BibTeX');
    button.title = 'Copy BibTeX';
    const icon = document.createElement('i');
    icon.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.setAttribute('role', 'status');
    button.append(icon, label);

    function show(state) {
        button.dataset.state = state;
        icon.className = state === 'success' ? 'fas fa-check' : 'fas fa-copy';
        label.textContent = state === 'success' ? '已复制' : state === 'error' ? '复制失败' : 'BibTeX';
    }

    let resetTimer;
    show('idle');
    button.addEventListener('click', async () => {
        clearTimeout(resetTimer);
        show('idle');
        try {
            const citation = fetchTextWithTimeout(url, 8000).then(text => {
                if (!text.trimStart().startsWith('@')) throw new Error('Invalid BibTeX');
                return text;
            });
            // Start the clipboard write during the click, before Safari loses user activation.
            if (navigator.clipboard?.write && window.ClipboardItem) {
                const data = citation.then(text => new Blob([text], { type: 'text/plain' }));
                await navigator.clipboard.write([new ClipboardItem({ 'text/plain': data })]);
            } else {
                const text = await citation;
                await navigator.clipboard.writeText(text);
            }
            show('success');
        } catch {
            show('error');
        }
        resetTimer = setTimeout(() => show('idle'), 1800);
    });
    return button;
}

function createPublicationItem(pub) {
    const item = document.createElement('li');
    item.className = 'pub-list-item with-thumbnail-expanded';

    const content = document.createElement('div');
    content.className = 'pub-content-wrapper';

    const line1 = document.createElement('div');
    line1.className = 'pub-line-1';

    const paperLink = (pub.tags || []).find(tag => tag.text === 'Paper' && hasUsableLink(tag.link));
    const title = document.createElement(paperLink ? 'a' : 'span');
    title.className = 'pub-title-text';
    title.textContent = pub.displayTitle || pub.title || 'Untitled Publication';
    if (paperLink) {
        title.href = normalizeAssetPath(paperLink.link);
        title.target = '_blank';
        title.rel = 'noopener noreferrer';
    }
    line1.appendChild(title);
    content.appendChild(line1);

    const line2 = document.createElement('div');
    line2.className = 'pub-line-2';
    line2.innerHTML = pub.authors || '';
    content.appendChild(line2);

    const line3 = document.createElement('div');
    line3.className = 'pub-line-3';

    const venue = document.createElement('span');
    venue.className = 'pub-venue';
    venue.title = getVenueFullName(pub.venue);
    const year = pub.venueYear || pub.year;
    venue.append(getVenueShortName(pub.venue));
    if (year) {
        const yearTag = document.createElement('span');
        yearTag.className = 'pub-venue-year';
        yearTag.textContent = year;
        venue.appendChild(yearTag);
    }
    line3.appendChild(venue);

    const highlight = getHighlightBadge(pub.highlight);
    const note = pub.venueNote || highlight;
    if (note) {
        const detail = document.createElement('span');
        detail.className = 'pub-venue-note';
        detail.textContent = note.replace(/^\((.*)\)$/, '$1').replace(', IF=', ' · IF ');
        line3.appendChild(detail);
    }
    const rank = ccfRanks.get(venue.title);
    const badges = document.createElement('span');
    badges.className = 'pub-badges';
    if (rank) {
        const badge = document.createElement('span');
        badge.className = 'pub-ccf';
        badge.title = 'CCF Recommended List, 7th edition (2026)';
        badge.textContent = 'CCF ' + rank;
        badges.appendChild(badge);
    }
    if (Number.isInteger(pub.citations)) {
        const citation = document.createElement(pub.scholarCites ? 'a' : 'span');
        citation.className = 'pub-citations';
        const count = document.createElement('strong');
        count.textContent = pub.citations;
        citation.append('Cited by ', count);
        citation.title = pub.citationsUpdated ? 'Google Scholar, ' + pub.citationsUpdated : 'Google Scholar';
        if (pub.scholarCites) {
            citation.href = 'https://scholar.google.com/scholar?cites=' + pub.scholarCites;
            citation.target = '_blank';
            citation.rel = 'noopener noreferrer';
        }
        badges.appendChild(citation);
    }
    if (badges.childElementCount) line3.appendChild(badges);
    content.appendChild(line3);

    if (pub.tags && Array.isArray(pub.tags)) {
        const line4 = document.createElement('div');
        line4.className = 'pub-line-4';

        pub.tags.forEach(tag => {
            const label = tag.text || 'Link';
            const usableLink = hasUsableLink(tag.link);
            if (label === 'Bibtex' && usableLink) {
                line4.appendChild(createBibtexButton(normalizeAssetPath(tag.link)));
                return;
            }

            const button = document.createElement(usableLink ? 'a' : 'span');
            button.className = 'pub-link-btn';
            const icon = document.createElement('i');
            icon.className = label === 'Code' ? 'fab fa-github' : 'fas fa-file-lines';
            icon.setAttribute('aria-hidden', 'true');
            button.append(icon, document.createTextNode(label));

            if (usableLink) {
                button.href = normalizeAssetPath(tag.link);
                button.target = '_blank';
                button.rel = 'noopener noreferrer';
            } else {
                button.classList.add('is-placeholder');
                button.title = 'Replace "#" with a real link in data/publications.json';
            }

            line4.appendChild(button);
        });

        if (line4.children.length > 0) {
            content.appendChild(line4);
        }
    }

    item.appendChild(content);

    if (pub.thumbnail) {
        const thumbBox = document.createElement('button');
        thumbBox.type = 'button';
        thumbBox.className = 'pub-thumbnail-box zoom-figure';
        thumbBox.setAttribute('aria-label', 'Enlarge figure: ' + pub.title);
        thumbBox.setAttribute('aria-haspopup', 'dialog');
        const zoom = document.createElement('span');
        zoom.innerHTML = '<i class="fas fa-expand" aria-hidden="true"></i>';
        thumbBox.append(zoom);
        thumbBox.addEventListener('click', () => {
            const dialog = document.createElement('dialog');
            dialog.id = 'figure-view';
            dialog.setAttribute('aria-label', pub.title);
            const close = document.createElement('button');
            close.setAttribute('aria-label', 'Close figure');
            close.textContent = '×';
            dialog.append(thumbImg.cloneNode(), close);
            document.body.append(dialog);
            close.onclick = () => dialog.close();
            dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
            dialog.onclose = () => dialog.remove();
            dialog.showModal();
        });

        const thumbImg = document.createElement('img');
        thumbImg.src = normalizeAssetPath(pub.thumbnail);
        thumbImg.alt = `${pub.title || 'Publication'} preview`;
        thumbImg.loading = 'lazy';
        thumbImg.onerror = function() {
            thumbBox.remove();
        };

        thumbBox.appendChild(thumbImg);
        item.appendChild(thumbBox);
    }

    return item;
}

function renderNewsItems(newsData, container) {
    container.innerHTML = '';

    newsData.forEach(newsItem => {
        const newsElement = document.createElement(container.tagName === 'UL' ? 'li' : 'div');
        newsElement.className = 'news-item news-entry';

        const dateElement = document.createElement('span');
        dateElement.className = 'news-date';
        dateElement.textContent = newsItem.date || '';

        const contentElement = document.createElement('div');
        contentElement.className = 'news-content';

        contentElement.innerHTML = newsItem.content || '';
        const venue = contentElement.querySelector('.news-venue');
        if (venue) {
            const rank = ccfRanks.get(getVenueFullName(venue.textContent));
            if (rank) {
                const label = document.createElement('span');
                label.className = 'news-ccf';
                label.textContent = '(CCF ' + rank + ')';
                venue.append(' ', label);
            }
        }

        if (Array.isArray(newsItem.links)) {
            newsItem.links.forEach(link => {
                const space = document.createTextNode(' ');
                contentElement.appendChild(space);

                const anchor = document.createElement('a');
                anchor.href = normalizeAssetPath(link.url || '#');
                anchor.textContent = link.text || 'Link';
                if (shouldOpenInNewTab(anchor.getAttribute('href'))) {
                    anchor.target = '_blank';
                    anchor.rel = 'noopener noreferrer';
                }
                contentElement.appendChild(anchor);
            });
        }

        newsElement.appendChild(dateElement);
        newsElement.appendChild(contentElement);
        container.appendChild(newsElement);
    });
}

function renderHonorsItems(honorsData, container) {
    container.innerHTML = '';

    honorsData.forEach(honorItem => {
        const honorElement = document.createElement('div');
        honorElement.className = 'honor-item';

        const yearElement = document.createElement('div');
        yearElement.className = 'honor-year';
        yearElement.textContent = honorItem.date || '';

        const contentElement = document.createElement('div');
        contentElement.className = 'honor-content';

        const titleElement = document.createElement('h3');
        titleElement.textContent = honorItem.title || '';
        if (honorItem.title?.startsWith('Champion,')) {
            const medal = document.createElement('span');
            medal.className = 'champion-medal';
            medal.setAttribute('aria-hidden', 'true');
            medal.textContent = '1';
            titleElement.prepend(medal);
        } else if (honorItem.title?.includes('Huawei Cup')) {
            titleElement.classList.add('huawei-cup');
        }
        contentElement.appendChild(titleElement);

        const descElement = document.createElement('p');
        if (honorItem.description) {
            descElement.innerHTML = honorItem.description;
        } else if (honorItem.orgUrl) {
            const link = document.createElement('a');
            link.href = honorItem.orgUrl;
            link.textContent = honorItem.org;
            descElement.appendChild(link);
        } else {
            descElement.textContent = honorItem.org || '';
            const isHnist = honorItem.org === 'Hunan Institute of Science and Technology';
            if (isHnist || honorItem.org === 'Shenzhen University') {
                const crest = document.createElement('span');
                crest.className = isHnist ? 'hnist-crest' : 'szu-crest';
                crest.setAttribute('aria-hidden', 'true');
                descElement.prepend(crest);
            }
        }
        contentElement.appendChild(descElement);

        honorElement.appendChild(yearElement);
        honorElement.appendChild(contentElement);
        container.appendChild(honorElement);
    });
}

function compareFeaturedPublications(a, b) {
    const orderA = a.featuredOrder ?? Number.MAX_SAFE_INTEGER;
    const orderB = b.featuredOrder ?? Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) {
        return orderA - orderB;
    }
    return compareAllPublications(a, b);
}

function compareAllPublications(a, b) {
    const yearA = getComparableYear(a);
    const yearB = getComparableYear(b);
    if (yearA !== yearB) {
        return yearB - yearA;
    }

    const acceptedA = String(a.type || '').toLowerCase() === 'accepted' ? 1 : 0;
    const acceptedB = String(b.type || '').toLowerCase() === 'accepted' ? 1 : 0;
    if (acceptedA !== acceptedB) {
        return acceptedB - acceptedA;
    }

    const orderA = a.featuredOrder ?? Number.MAX_SAFE_INTEGER;
    const orderB = b.featuredOrder ?? Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) {
        return orderA - orderB;
    }

    return String(a.title || '').localeCompare(String(b.title || ''));
}

function getComparableYear(pub) {
    const parsedYear = parseInt(pub.year, 10);
    if (!Number.isNaN(parsedYear)) {
        return parsedYear;
    }
    return String(pub.type || '').toLowerCase() === 'accepted' ? 0 : 9999;
}

function getYearLabel(pub) {
    const parsedYear = parseInt(pub.year, 10);
    if (!Number.isNaN(parsedYear)) {
        return String(parsedYear);
    }
    return 'Preprints / Under Review';
}

function getPublicationFilter() {
    const params = new URLSearchParams(window.location.search);
    return params.get('filter') || 'all';
}

function updateFilterButtons(filter) {
    document.querySelectorAll('.filter-link').forEach(link => {
        link.classList.remove('active');
    });

    if (filter === 'first-author') {
        const element = document.getElementById('filter-first');
        if (element) {
            element.classList.add('active');
        }
    } else if (filter === 'accepted') {
        const element = document.getElementById('filter-accepted');
        if (element) {
            element.classList.add('active');
        }
    } else {
        const element = document.getElementById('filter-all');
        if (element) {
            element.classList.add('active');
        }
    }
}

function getHighlightBadge(highlightText) {
    const text = String(highlightText || '').toLowerCase();
    if (text.includes('oral')) {
        return 'Oral';
    }
    if (text.includes('spotlight')) {
        return 'Spotlight';
    }
    if (text.includes('book')) {
        return 'Book';
    }
    if (text.includes('new')) {
        return 'New';
    }
    return '';
}


function getVenueShortName(venueStr) {
    if (!venueStr) {
        return 'Preprint';
    }

    let revisionSuffix = '';
    if (venueStr.toLowerCase().includes('major revision')) {
        revisionSuffix = ', Major';
    } else if (venueStr.toLowerCase().includes('minor revision')) {
        revisionSuffix = ', Minor';
    }

    let s = venueStr.replace(/\d{4}/g, '').trim();

    const conferences = ['NeurIPS', 'ICML', 'CVPR', 'ICCV', 'ECCV', 'ICRA', 'AAAI', 'GLOBECOM', 'INFOCOM', 'MOBICOM', 'WHISPERS', 'ICCPR'];
    for (const conf of conferences) {
        if (s.includes(conf)) {
            return conf + revisionSuffix;
        }
    }

    if (s.toLowerCase().includes('arxiv')) {
        return 'ArXiv' + revisionSuffix;
    }

    if (s.includes('TDSC')) return 'IEEE TDSC' + revisionSuffix;
    if (s.includes('TMC')) return 'IEEE TMC' + revisionSuffix;
    if (s.includes('JSAC')) return 'IEEE JSAC' + revisionSuffix;
    if (s.includes('TGCN')) return 'IEEE TGCN' + revisionSuffix;
    if (s.includes('LNET')) return 'IEEE LNET' + revisionSuffix;
    if (s.includes('TNSE')) return 'IEEE TNSE' + revisionSuffix;
    if (s.includes('IOTJ') || s.includes('IoTJ')) return 'IEEE IoTJ' + revisionSuffix;
    if (s.includes('TGRS') || (s.includes('Geoscience') && s.includes('Remote Sensing'))) return 'IEEE TGRS' + revisionSuffix;
    if (s.includes('TNNLS') || (s.includes('Neural Networks') && s.includes('Learning Systems'))) return 'IEEE TNNLS' + revisionSuffix;
    if (s.includes('Geodesy') && s.includes('Geoinformation')) return 'JGSIS' + revisionSuffix;
    if (s.includes('Geodaetica') || s.includes('测绘学报')) return '测绘学报' + revisionSuffix;
    if (s.includes('Instrumentation') && s.includes('Measurement')) return 'IEEE TIM' + revisionSuffix;
    if (s.includes('Selected Topics') && s.includes('Applied Earth')) return 'IEEE JSTARS' + revisionSuffix;
    if (s.includes('WHISPERS')) return 'WHISPERS' + revisionSuffix;
    if (s.includes('International Journal of Remote Sensing')) return 'IJRS' + revisionSuffix;
    if (s.includes('ICCPR')) return 'ICCPR' + revisionSuffix;

    return s || 'Preprint';
}

function getVenueFullName(venueStr) {
    if (!venueStr) {
        return '';
    }

    const s = venueStr.replace(/\d{4}/g, '').trim();

    if (s.includes('TDSC')) return 'IEEE Transactions on Dependable and Secure Computing';
    if (s.includes('TMC')) return 'IEEE Transactions on Mobile Computing';
    if (s.includes('JSAC')) return 'IEEE Journal on Selected Areas in Communications';
    if (s.includes('TGCN')) return 'IEEE Transactions on Green Communications and Networking';
    if (s.includes('TNSE')) return 'IEEE Transactions on Network Science and Engineering';
    if (s.includes('IoTJ') || s.includes('IOTJ')) return 'IEEE Internet of Things Journal';
    if (s.includes('LNET') || s.includes('LNet')) return 'IEEE Networking Letters';

    if (s.includes('NeurIPS')) return 'Annual Conference on Neural Information Processing Systems';
    if (s.includes('ICML')) return 'International Conference on Machine Learning';
    if (s.includes('CVPR')) return 'IEEE/CVF Conference on Computer Vision and Pattern Recognition';
    if (s.includes('ICCV')) return 'IEEE/CVF International Conference on Computer Vision';
    if (s.includes('ECCV')) return 'European Conference on Computer Vision';
    if (s.includes('ICRA')) return 'IEEE International Conference on Robotics and Automation';
    if (s.includes('AAAI')) return 'AAAI Conference on Artificial Intelligence';
    if (s.includes('GLOBECOM')) return 'IEEE Global Communications Conference';
    if (s.includes('INFOCOM')) return 'IEEE International Conference on Computer Communications';
    if (s.includes('MOBICOM')) return 'Annual International Conference on Mobile Computing and Networking';

    if (s.toLowerCase().includes('arxiv')) return 'arXiv preprint';
    if (s.includes('TGRS')) return 'IEEE Transactions on Geoscience and Remote Sensing';
    if (s.includes('TMM')) return 'IEEE Transactions on Multimedia';
    if (s.includes('TNNLS')) return 'IEEE Transactions on Neural Networks and Learning Systems';
    if (s.includes('Geodesy') && s.includes('Geoinformation')) return 'Journal of Geodesy and Geoinformation Science';
    if (s.includes('Geodaetica') || s.includes('测绘学报')) return '测绘学报 (Acta Geodaetica et Cartographica Sinica)';
    if (s.includes('Instrumentation') && s.includes('Measurement')) return 'IEEE Transactions on Instrumentation and Measurement';
    if (s.includes('Selected Topics') && s.includes('Applied Earth')) return 'IEEE Journal of Selected Topics in Applied Earth Observations and Remote Sensing';
    if (s.includes('WHISPERS')) return 'Workshop on Hyperspectral Imaging and Signal Processing: Evolution in Remote Sensing';
    if (s.includes('International Journal of Remote Sensing')) return 'International Journal of Remote Sensing';
    if (s.includes('ICCPR')) return 'International Conference on Computing and Pattern Recognition';

    return s;
}

function getDataPath(fileName) {
    return window.location.pathname.includes('/pages/') ? `../data/${fileName}` : `data/${fileName}`;
}

function normalizeAssetPath(path) {
    if (!path) {
        return path;
    }

    if (/^(https?:|mailto:|tel:|#)/i.test(path)) {
        return path;
    }

    if (window.location.pathname.includes('/pages/') && !path.startsWith('../')) {
        return `../${path}`;
    }

    return path;
}

function hasUsableLink(path) {
    return Boolean(path) && path !== '#';
}

function handleJsonResponse(response) {
    if (!response.ok) {
        throw new Error(`Request failed: ${response.status}`);
    }
    return response.text().then(text => JSON.parse(text));
}

function makeAllLinksOpenInNewTab() {
    document.querySelectorAll('a').forEach(link => {
        const href = link.getAttribute('href');
        if (shouldOpenInNewTab(href)) {
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
        }
    });
}

function shouldOpenInNewTab(href) {
    if (!href) {
        return false;
    }
    if (href.startsWith('#')) {
        return false;
    }
    if (href.startsWith('../') || href.startsWith('./')) {
        return false;
    }
    if (/^[a-zA-Z]:\\/.test(href)) {
        return false;
    }
    if (href.endsWith('.html')) {
        return false;
    }
    return true;
}

function setupLinkObserver() {
    if (!document.body) {
        return;
    }

    const observer = new MutationObserver(mutations => {
        let shouldRefreshLinks = false;

        for (const mutation of mutations) {
            if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
                shouldRefreshLinks = true;
                break;
            }
        }

        if (shouldRefreshLinks) {
            makeAllLinksOpenInNewTab();
        }
    });

    observer.observe(document.body, {
        childList: true,
        subtree: true
    });
}
