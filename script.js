const calme = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Hasard a graine fixe : le labyrinthe est le meme a chaque visite.
function hasard(graine) {
    return () => {
        graine = (graine + 0x6d2b79f5) | 0;
        let t = Math.imul(graine ^ (graine >>> 15), 1 | graine);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Labyrinthe invisible : une onde part du point touche, s'arrete aux murs et les dessine, puis tout s'efface.
function labyrinthe(canvas, { maille, densite, graine, obstacles = () => [], creature = false, bords = false, surCapture }) {
    const VITESSE = 620, MEMOIRE = 3800, RAYONS = 900;
    const ctx = canvas.getContext('2d');
    let L = 0, H = 0, colonnes, lignes, murs = [], fermes, ondes = [], image = 0;
    let bete = null, avant = 0;

    function construire() {
        const r = canvas.getBoundingClientRect();
        if (!r.width) return;
        const dpr = Math.min(devicePixelRatio || 1, 2);
        L = r.width; H = r.height;
        canvas.width = L * dpr; canvas.height = H * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const pas = Math.min(maille, L / 9);
        colonnes = Math.round(L / pas); lignes = Math.max(3, Math.round(H / pas));
        const px = L / colonnes, py = H / lignes, tirage = hasard(graine);
        const blocs = obstacles().map(b => ({ x1: b.left - r.left - 10, y1: b.top - r.top - 4, x2: b.right - r.left + 10, y2: b.bottom - r.top + 4 }));
        const libre = (x1, y1, x2, y2) => !blocs.some(b => x2 > b.x1 - 12 && x1 < b.x2 + 12 && y2 > b.y1 - 12 && y1 < b.y2 + 12);
        murs = []; fermes = new Set(); ondes = [];
        for (let c = 0; c < colonnes; c++) for (let l = 0; l < lignes; l++) {
            if (c && tirage() < densite && libre(c * px, l * py, c * px, (l + 1) * py)) {
                murs.push([c * px, l * py, c * px, (l + 1) * py]); fermes.add(`v${c},${l}`);
            }
            if (l && tirage() < densite && libre(c * px, l * py, (c + 1) * px, l * py)) {
                murs.push([c * px, l * py, (c + 1) * px, l * py]); fermes.add(`h${c},${l}`);
            }
        }
        if (bords) murs.push([1, 1, L - 1, 1], [L - 1, 1, L - 1, H - 1], [L - 1, H - 1, 1, H - 1], [1, H - 1, 1, 1]);
        blocs.forEach(b => {
            // Entre deux lignes de texte qui se touchent, pas de trait : seul le contour de l'ensemble compte.
            const bord = y => Math.max(b.x1, ...blocs.filter(o => o !== b && o.x1 <= b.x1 && y > o.y1 - 8 && y < o.y2 + 8).map(o => o.x2));
            const cotes = [[b.x2, b.y1, b.x2, b.y2], [b.x1, b.y2, b.x1, b.y1], ...[b.y1, b.y2].filter(y => bord(y) < b.x2).map(y => [bord(y), y, b.x2, y])];
            cotes.forEach(m => { m.bloc = b; murs.push(m); });
        });
        if (creature) bete = { c: colonnes - 2, l: 1, x: (colonnes - 1.5) * px, y: 1.5 * py, chemin: [], vue: -1e9 };
        dessiner(performance.now());
    }

    function emettre(x, y) {
        if (!L) construire();
        const max = Math.hypot(L, H) * 0.8;
        const dist = new Float32Array(RAYONS), touche = new Int16Array(RAYONS).fill(-1);
        const actifs = murs.map((m, i) => [m, i]).filter(([m]) => !(m.bloc && x > m.bloc.x1 && x < m.bloc.x2 && y > m.bloc.y1 && y < m.bloc.y2));
        for (let i = 0; i < RAYONS; i++) {
            const a = i / RAYONS * 2 * Math.PI, dx = Math.cos(a), dy = Math.sin(a);
            let d = max, t = -1;
            for (const [m, k] of actifs) {
                const ex = m[2] - m[0], ey = m[3] - m[1], det = ex * dy - ey * dx;
                if (Math.abs(det) < 1e-9) continue;
                const fx = m[0] - x, fy = m[1] - y;
                const s = (ex * fy - ey * fx) / det, u = (dx * fy - dy * fx) / det;
                if (s > 0.5 && s < d && u >= 0 && u <= 1) { d = s; t = k; }
            }
            dist[i] = d; touche[i] = t;
        }
        ondes.push({ x, y, dist, touche, max, debut: calme ? -1e6 : performance.now(), fin: performance.now() });
        if (ondes.length > 5) ondes.shift();
        if (bete) poursuivre(x, y);
        lancer();
    }

    // Chemin le plus court vers le bruit, sans traverser les murs.
    function poursuivre(x, y) {
        const but = `${Math.min(colonnes - 1, Math.floor(x / L * colonnes))},${Math.min(lignes - 1, Math.floor(y / H * lignes))}`;
        const depart = `${bete.c},${bete.l}`, venu = new Map([[depart, null]]), file = [[bete.c, bete.l]];
        while (file.length) {
            const [c, l] = file.shift();
            if (`${c},${l}` === but) break;
            for (const [nc, nl, mur] of [[c + 1, l, `v${c + 1},${l}`], [c - 1, l, `v${c},${l}`], [c, l + 1, `h${c},${l + 1}`], [c, l - 1, `h${c},${l}`]]) {
                const cle = `${nc},${nl}`;
                if (nc < 0 || nl < 0 || nc >= colonnes || nl >= lignes || fermes.has(mur) || venu.has(cle)) continue;
                venu.set(cle, `${c},${l}`); file.push([nc, nl]);
            }
        }
        bete.chemin = [];
        for (let k = but; venu.get(k); k = venu.get(k)) bete.chemin.unshift(k.split(',').map(Number));
    }

    function avancer(ms) {
        let reste = ms * 0.11;
        while (bete.chemin.length && reste > 0) {
            const [c, l] = bete.chemin[0], x = (c + 0.5) * L / colonnes, y = (l + 0.5) * H / lignes;
            const d = Math.hypot(x - bete.x, y - bete.y);
            if (d <= reste) {
                Object.assign(bete, { x, y, c, l }); bete.chemin.shift(); reste -= d;
                if (!bete.chemin.length && surCapture) surCapture();
            } else { bete.x += (x - bete.x) / d * reste; bete.y += (y - bete.y) / d * reste; reste = 0; }
        }
    }

    function dessiner(t) {
        // Lu a chaque image : la couleur de la section change avec le projet choisi.
        const style = getComputedStyle(canvas), couleurMur = style.getPropertyValue('--accent'), couleurOnde = style.color;
        ctx.clearRect(0, 0, L, H);
        ctx.lineCap = 'round';
        ondes = ondes.filter(o => t - o.fin < MEMOIRE + o.max / VITESSE * 1000);
        for (const o of ondes) {
            const r = VITESSE * (t - o.debut) / 1000, pas = 2 * Math.PI / RAYONS;
            const point = (i, d) => [o.x + Math.cos(i * pas) * d, o.y + Math.sin(i * pas) * d];
            // Traits groupes par opacite : une dizaine de traces par image au lieu de neuf cents.
            const niveaux = Array.from({ length: 12 }, () => new Path2D());
            const front = new Path2D();
            for (let i = 0; i < RAYONS; i++) {
                const j = (i + 1) % RAYONS;
                if (r < o.dist[i] && r < o.dist[j]) { front.moveTo(...point(i, r)); front.lineTo(...point(j, r)); }
                if (o.touche[i] < 0 || o.touche[i] !== o.touche[j] || r < o.dist[i]) continue;
                const age = calme ? 0 : t - o.debut - o.dist[i] / VITESSE * 1000;
                const n = Math.ceil((1 - age / MEMOIRE) * 12) - 1;
                if (n < 0) continue;
                niveaux[Math.min(n, 11)].moveTo(...point(i, o.dist[i])); niveaux[Math.min(n, 11)].lineTo(...point(j, o.dist[j]));
            }
            // Les murs s'amincissent au lieu de palir : le jaune reste jaune.
            ctx.strokeStyle = couleurMur; ctx.globalAlpha = 1;
            niveaux.forEach((p, n) => { ctx.lineWidth = 0.4 * (n + 1); ctx.stroke(p); });
            const reste = calme ? 1 : 1 - (t - o.fin) / MEMOIRE;
            if (reste > 0) { ctx.fillStyle = couleurOnde; ctx.beginPath(); ctx.arc(o.x, o.y, 6 * reste, 0, 7); ctx.fill(); }
            ctx.strokeStyle = couleurOnde; ctx.lineWidth = 2; ctx.globalAlpha = Math.max(0, 0.7 * (1 - r / o.max)); ctx.stroke(front);
            if (bete) {
                const d = Math.hypot(bete.x - o.x, bete.y - o.y);
                const i = Math.round((Math.atan2(bete.y - o.y, bete.x - o.x) + 2 * Math.PI) / pas) % RAYONS;
                if (r > d && o.dist[i] > d && t - o.fin < MEMOIRE) bete.vue = t;
            }
        }
        if (bete && t - bete.vue < 900) {
            ctx.globalAlpha = 1 - (t - bete.vue) / 900; ctx.fillStyle = '#ffb8cf';
            ctx.beginPath(); ctx.arc(bete.x, bete.y, Math.min(L / colonnes, H / lignes) * 0.24, 0, 7); ctx.fill();
        }
        ctx.globalAlpha = 1;
    }

    function lancer() {
        if (image) return;
        avant = performance.now();
        const boucle = t => {
            if (bete) avancer(Math.min(50, t - avant));
            avant = t; dessiner(t);
            image = ondes.length || (bete && bete.chemin.length) ? requestAnimationFrame(boucle) : 0;
        };
        image = requestAnimationFrame(boucle);
    }

    let largeur = 0;
    new ResizeObserver(() => {
        const r = canvas.getBoundingClientRect();
        // Sur telephone, la barre d'adresse change la hauteur en defilant : on ne reconstruit que si la largeur change.
        if (r.width && Math.round(r.width) !== largeur) { largeur = Math.round(r.width); construire(); }
    }).observe(canvas);
    return { emettre, construire, milieu: () => [L * 0.45, H * 0.52] };
}

// Accueil : le texte est un obstacle, l'onde en dessine le contour.
const hero = document.querySelector('.hero');
if (hero) {
    const canvas = hero.querySelector('canvas');
    const blocs = () => [...hero.querySelectorAll('h1, p, .nav a, .actions a, .actions button')].flatMap(e => {
        const plage = document.createRange(); plage.selectNodeContents(e);
        return e.matches('.button') ? [e.getBoundingClientRect()] : [...plage.getClientRects()];
    });
    const jeu = labyrinthe(canvas, { maille: 78, densite: 0.4, graine: 7, obstacles: blocs });
    const depuis = (x, y) => { const r = canvas.getBoundingClientRect(); jeu.emettre(x - r.left, y - r.top); };
    hero.addEventListener('click', e => { if (!e.target.closest('a, button')) depuis(e.clientX, e.clientY); });
    hero.querySelector('[data-echo]').addEventListener('click', e => {
        const b = e.currentTarget.getBoundingClientRect(); depuis(b.left + b.width / 2, b.top + b.height / 2);
    });
    document.fonts.ready.then(() => { jeu.construire(); depuis(innerWidth * 0.72, innerHeight * 0.42); });
}

const demos = {
    maze(el) {
        const texte = el.querySelector('p'), canvas = el.querySelector('canvas');
        const jeu = labyrinthe(canvas, {
            maille: 62, densite: 0.36, graine: 21, creature: true, bords: true,
            surCapture: () => { texte.textContent = 'La créature est arrivée là où vous avez fait du bruit.'; },
        });
        const bruit = (x, y) => { texte.textContent = 'Elle a entendu. Elle vient vers le bruit.'; jeu.emettre(x, y); };
        canvas.addEventListener('click', e => { const r = canvas.getBoundingClientRect(); bruit(e.clientX - r.left, e.clientY - r.top); });
        el.querySelector('button').addEventListener('click', () => bruit(...jeu.milieu()));
    },

    requests(el) {
        const champ = el.querySelector('.requests'), texte = el.querySelector('p');
        el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
            champ.querySelector(`[data-de="${b.dataset.x}"]`)?.remove();
            const s = document.createElement('span');
            s.dataset.de = b.dataset.x; s.style.left = b.dataset.x; s.style.top = b.dataset.y; s.textContent = b.textContent;
            champ.append(s); texte.textContent = `${b.textContent} : alerte levée.`;
        }));
    },

    pairing(el) {
        const bouton = el.querySelector('button'), texte = el.querySelector('p'), qr = el.querySelector('.qr'), tirage = hasard(4);
        const N = 15, coin = (x, y) => (x < 5 && y < 5) || (x > N - 6 && y < 5) || (x < 5 && y > N - 6);
        let d = '';
        for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) if (!coin(x, y) && tirage() < 0.5) d += `M${x} ${y}h1v1h-1z`;
        for (const [x, y] of [[0, 0], [N - 4, 0], [0, N - 4]]) d += `M${x} ${y}h4v4h-4zM${x + 1} ${y + 1}v2h2v-2z`;
        qr.setAttribute('d', d);
        bouton.addEventListener('click', () => {
            const fait = el.classList.toggle('done');
            bouton.textContent = fait ? 'Recommencer' : 'Approuver ce PC';
            texte.textContent = fait ? 'PC appairé : le serveur le reconnaît, même après un redémarrage.' : 'Le PC affiche un QR code et attend une personne autorisée.';
        });
    },

    voice(el) {
        const canvas = el.querySelector('canvas'), ctx = canvas.getContext('2d'), etapes = [...el.querySelectorAll('li')], bouton = el.querySelector('button');
        const force = [0.35, 1, 0.12, 0.8], DUREE = 1500;
        let debut = 0;
        function dessiner(t) {
            const r = canvas.getBoundingClientRect(); if (!r.width) return;
            const dpr = Math.min(devicePixelRatio || 1, 2);
            canvas.width = r.width * dpr; canvas.height = r.height * dpr; ctx.scale(dpr, dpr); ctx.translate(r.width / 2, r.height / 2);
            const etape = debut ? Math.floor(Math.max(0, t - debut) / DUREE) : -1, R = r.height * 0.27;
            ctx.strokeStyle = getComputedStyle(canvas).getPropertyValue('--accent'); ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.beginPath();
            for (let i = 0; i < 64; i++) {
                const a = i / 64 * 2 * Math.PI;
                const onde = Math.abs(Math.sin(i * 0.9 + t / 130) * Math.sin(i * 0.37 - t / 210));
                const h = r.height * (0.02 + 0.19 * (force[etape] || 0) * (calme ? 0.5 : onde));
                ctx.moveTo(Math.cos(a) * R, Math.sin(a) * R); ctx.lineTo(Math.cos(a) * (R + h), Math.sin(a) * (R + h));
            }
            ctx.stroke();
            etapes.forEach((li, i) => li.classList.toggle('on', i === etape));
            if (etape >= 0 && etape < 4) return requestAnimationFrame(dessiner);
            if (debut) { debut = 0; bouton.disabled = false; dessiner(t); }
        }
        new ResizeObserver(() => { if (!debut) dessiner(0); }).observe(canvas);
        bouton.addEventListener('click', () => { bouton.disabled = true; debut = performance.now(); requestAnimationFrame(dessiner); });
    },

    race(el) {
        const bouton = el.querySelector('button'), pistes = [...el.querySelectorAll('[data-s]')];
        const poser = (p, s) => {
            const total = +p.dataset.s, n = Math.min(s, total);
            p.querySelector('i').style.transform = `scaleX(${n / total})`;
            p.querySelector('output').textContent = `${n.toFixed(1).replace('.', ',')} s`;
        };
        bouton.addEventListener('click', () => {
            bouton.disabled = true;
            const debut = performance.now();
            const boucle = t => {
                const s = Math.max(0, t - debut) / 1000;
                pistes.forEach(p => poser(p, s));
                if (pistes.some(p => s < +p.dataset.s)) requestAnimationFrame(boucle);
                else { bouton.disabled = false; bouton.textContent = 'Relancer'; }
            };
            requestAnimationFrame(boucle);
        });
    },
};
document.querySelectorAll('[data-demo]').forEach(el => demos[el.dataset.demo](el));

// Projets : choisir un nom ouvre sa scene et change la couleur de la section.
const scene = document.querySelector('.stage');
if (scene) {
    const articles = [...scene.querySelectorAll('article')];
    const ouvrir = choisi => {
        articles.forEach(a => {
            a.querySelector('.panel').classList.toggle('open', a === choisi);
            a.querySelector('h3 button').setAttribute('aria-expanded', a === choisi);
        });
        scene.className = `stage ${choisi.dataset.tone}`;
    };
    articles.forEach(a => a.querySelector('h3 button').addEventListener('click', () => {
        ouvrir(a);
        history.replaceState(null, '', `#${a.id}`);
        if (innerWidth < 900) a.scrollIntoView({ block: 'start' });
    }));
    const depuisAdresse = () => {
        const a = articles.find(x => `#${x.id}` === location.hash);
        if (a) { ouvrir(a); scene.scrollIntoView({ behavior: 'instant' }); }
    };
    ouvrir(articles[0]);
    depuisAdresse();
    addEventListener('hashchange', depuisAdresse);
}
