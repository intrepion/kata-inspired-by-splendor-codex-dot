"use strict";
(() => {
    const E = window.Prism, $ = (id) => document.getElementById(id), labels = {
        pearl: "Pearl",
        azure: "Azure",
        jade: "Jade",
        coral: "Coral",
        ink: "Ink",
        gold: "Gold",
    }, symbols = {
        pearl: "○",
        azure: "≈",
        jade: "♧",
        coral: "△",
        ink: "☾",
        gold: "✦",
    };
    const palette = {
        pearl: "#eee5d1",
        azure: "#74bce3",
        jade: "#7bc5a3",
        coral: "#ed987f",
        ink: "#b6a0d9",
        gold: "#edc264",
    };
    let state = null, selection = [], selected = null, goldUse = {}, returns = E.bag(), timer, epoch = 0;
    // Keep the key so existing two-player saves can be upgraded without losing progress.
    const testing = new URLSearchParams(location.search).has("test");
    const storage = testing ? "prism-atelier-test-v1" : "prism-atelier-v1";
    const seatName = (seat) => seat === 0 ? "Your atelier" : `${E.playerName(seat)} · Automaton ${seat}`;
    function gem(k, n = "") {
        return `<span class="gem" style="--gem:${palette[k]}" aria-hidden="true">${n || symbols[k]}</span>`;
    }
    function costs(cost, p = null) {
        return `<div class="costs">${E.colors
            .filter((k) => cost[k])
            .map((k) => `<span class="cost" title="${labels[k]}: ${cost[k]}${p ? ` (you have ${p.bonuses[k]} craft)` : ""}" aria-label="${cost[k]} ${labels[k]}">${gem(k)}${cost[k]}</span>`)
            .join("")}</div>`;
    }
    function art(c) {
        const color = palette[c.color], i = c.art, t = c.tier;
        return `<div class="art" style="--wash:${color}55"><svg viewBox="0 0 240 130" role="img" aria-label="Original geometric illustration of ${c.name}"><circle cx="${170 - i * 8}" cy="${24 + i * 3}" r="${13 + t * 4}" fill="${color}" opacity=".36"/><path d="M0 110 Q60 70 120 107T240 100V130H0Z" fill="#0f2633"/><path d="M0 121 Q65 93 135 119T240 110" fill="none" stroke="${color}" opacity=".4"/><g stroke="${color}" fill="#19343f" stroke-width="1.4"><path d="M${56 + i * 3} 103V${63 - t * 6}L120 ${17 + i * 2}l${64 - i * 3} ${46 - t * 6}V103Z"/><path d="M60 103h120M70 103V65h100v38M90 103V72h60v31M120 20v82M60 62h120"/><ellipse cx="120" cy="68" rx="${32 + t * 7}" ry="${12 + i * 2}" fill="none" transform="rotate(${i * 17} 120 68)"/><path d="m120 41 13 24-13 25-13-25Z" fill="${color}" opacity=".75"/><path d="M45 104h150v6H45Z"/></g><g fill="${color}"><circle cx="33" cy="28" r="1.5"/><circle cx="207" cy="64" r="1.5"/><path d="m45 51 2-5 2 5-2 5Z"/></g></svg></div>`;
    }
    function plan(c) {
        const p = state.players[0], pay = E.payment(p, c), cost = E.due(p, c), need = Object.values(cost).reduce((a, b) => a + b, 0);
        return `<button class="plan ${pay ? "affordable" : ""}" data-card="${c.id}" aria-label="${c.name}, tier ${c.tier}, ${c.points} prestige, ${labels[c.color]} permanent discount. ${pay ? "Affordable." : "Not affordable yet."} Inspect plan.">${art(c)}<div class="plan-top"><span class="points">${c.points || "·"}</span><span class="bonus">+${gem(c.color)}</span></div><div class="plan-body"><h3>${c.name}</h3>${costs(c.cost)}<div class="plan-foot">${pay ? "✧ Ready to build" : `${need} tokens after craft`} · +1 ${labels[c.color]} craft</div></div></button>`;
    }
    function patron(n) {
        const p = state.players[0];
        return `<div class="patron"><span class="crest">✧</span><h3>${n.name}</h3>${costs(n.cost, p)}<div class="progress">${E.colors
            .filter((k) => n.cost[k])
            .map((k) => `${labels[k]} ${Math.min(n.cost[k], p.bonuses[k])}/${n.cost[k]}`)
            .join(" · ")}</div></div>`;
    }
    function save() {
        try {
            localStorage.setItem(storage, JSON.stringify(state));
        }
        catch { }
    }
    function open(id) {
        if (!$(id).open)
            $(id).showModal();
    }
    function closeAll() {
        document.querySelectorAll("dialog[open]").forEach((d) => d.close());
    }
    function isHuman() {
        return state && state.current === 0 && state.phase === "action";
    }
    function render() {
        $("welcome").hidden = !!state;
        $("play-area").hidden = !state;
        if (!state)
            return;
        const focus = document.activeElement?.id;
        $("players").innerHTML = state.players
            .map((p, i) => `<article class="player ${state.current === i && state.phase !== "done" ? "active" : ""}"><div><h2>${seatName(i)} ${state.first === i ? "♧" : ""}</h2><span class="sub">${state.first === i ? "FIRST ARTISAN · " : ""}${p.owned.length} PLANS · ${p.reserved.length}/3 RESERVED · ${E.total(p.tokens)}/10 TOKENS</span></div><div class="score">${p.score}<small> / 15</small></div><div class="holdings" aria-label="Tokens and permanent discounts">${E.keys.map((k) => `<span class="chip" title="${labels[k]}: ${p.tokens[k]} tokens${k !== "gold" ? `, ${p.bonuses[k]} permanent discounts` : ""}">${gem(k)}${p.tokens[k]}${k !== "gold" ? `<small>+${p.bonuses[k]} craft</small>` : ""}</span>`).join("")}</div>${i && p.reserved.length ? `<div class="sub" style="grid-column:1/-1">RESERVES: ${p.reserved.map((c) => (c.public ? c.name : `Hidden tier ${c.tier}`)).join(" · ")}</div>` : ""}</article>`)
            .join("");
        const order = Array.from({ length: state.players.length }, (_, n) => (state.first + n) % state.players.length);
        $("turn-order").innerHTML = order
            .map((seat) => `<li ${state.current === seat && state.phase !== "done" ? 'aria-current="step"' : ""}>${E.playerName(seat)}${seat === state.first ? " ♧" : ""}</li>`)
            .join("");
        const done = state.phase === "done";
        $("phase-label").textContent = done
            ? "EXHIBITION COMPLETE"
            : `${state.current ? E.playerName(state.current).toUpperCase() + "’S" : "YOUR"} TURN${state.final ? " · FINAL ROUND" : ""}`;
        $("status").textContent = done
            ? "The stars have their favorite."
            : state.current
                ? `${E.playerName(state.current)} is considering…`
                : state.phase === "return"
                    ? "Choose tokens to return."
                    : state.phase === "noble"
                        ? "A patron is ready to visit."
                        : "What will you create?";
        $("guidance").textContent = done
            ? "Compare the final ateliers below."
            : state.final
                ? "Finish this round. Highest prestige wins; fewer purchased plans breaks a tie."
                : "Collect gems, build a plan, or reserve one for later. One action per turn.";
        $("market").innerHTML = [2, 1, 0]
            .map((t) => `<section class="tier" aria-label="Tier ${t + 1} plans"><button class="deck" data-deck="${t + 1}" ${!isHuman() || !state.decks[t].length || state.players[0].reserved.length === 3 ? "disabled" : ""} aria-label="Reserve hidden tier ${t + 1} plan, ${state.decks[t].length} remaining"><span>TIER</span><b>${["I", "II", "III"][t]}</b><span>${state.decks[t].length} left</span><span>Reserve ↗</span></button>${state.market[t].map(plan).join("")}</section>`)
            .join("");
        $("bank").innerHTML = E.keys
            .map((k, i) => `<button id="gem-${k}" class="supply ${k === "gold" ? "gold" : ""} ${k !== "gold" && selection.includes(k) ? "selected" : ""}" data-gem="${k}" ${!isHuman() || k === "gold" || !state.bank[k] ? "disabled" : ""} aria-label="${labels[k]}, ${state.bank[k]} in supply${k !== "gold" ? `. Select ${i + 1}. Selected ${selection.filter((x) => x === k).length}` : ""}" aria-pressed="${k !== "gold" && selection.includes(k)}">${gem(k)}<span>${labels[k]}</span><b>${state.bank[k]}</b></button>`)
            .join("");
        const legal = isHuman() ? E.actions(E.view(state, 0)) : [];
        $("pass").hidden = !legal.some((a) => a.type === "pass");
        const valid = legal.some((a) => a.type === "take" &&
            a.colors.length === selection.length &&
            E.colors.every((k) => a.colors.filter((x) => x === k).length ===
                selection.filter((x) => x === k).length));
        $("take").disabled = !isHuman() || !valid;
        $("clear").disabled = !selection.length;
        $("take-summary").textContent = selection.length
            ? `Collect: ${selection.map((k) => labels[k]).join(" + ")}${valid ? "" : " · choose a legal set"}`
            : "Select gems to collect. Click a color twice for a double.";
        $("patrons").innerHTML =
            state.patrons.map(patron).join("") ||
                "<p>All patrons have found an atelier.</p>";
        $("reserves").innerHTML =
            state.players[0].reserved.map(plan).join("") +
                Array.from({ length: 3 - state.players[0].reserved.length }, () => '<div class="empty-slot">A future masterpiece</div>').join("");
        $("reserve-count").textContent = `${state.players[0].reserved.length}/3`;
        $("journal").innerHTML = state.log
            .slice(0, 10)
            .map((x) => `<li>${x}</li>`)
            .join("");
        $("round").textContent =
            `ROUND ${Math.floor(Math.max(0, state.turn - (done ? 1 : 0)) / state.players.length) + 1} · ${state.turn} TURNS COMPLETED`;
        $("hint").disabled = !isHuman();
        $("outcome").hidden = !done;
        if (done) {
            $("result-title").textContent =
                state.winners.length > 1
                    ? "A shared constellation."
                    : state.winners[0] === 0
                        ? "Your masterpiece shines brightest."
                        : `${E.playerName(state.winners[0])} takes the exhibition.`;
            $("result-detail").textContent =
                state.players
                    .map((p, i) => `${E.playerName(i)}: ${p.score} prestige, ${p.owned.length} purchased plans, ${p.patrons.length} patrons`)
                    .join(" · ") +
                    ". Equal prestige is decided by fewer purchased plans; a further tie is shared.";
        }
        if (focus && $(focus))
            $(focus).focus({ preventScroll: true });
    }
    function advance(a) {
        if (!state)
            return;
        try {
            state = E.apply(state, a);
        }
        catch (e) {
            $("guidance").textContent = e.message;
            return;
        }
        selection = [];
        save();
        render();
        synchronize();
    }
    function synchronize() {
        clearTimeout(timer);
        if (!state || state.phase === "done")
            return;
        if (state.current !== 0) {
            const token = epoch, seat = state.current;
            timer = setTimeout(() => {
                if (token !== epoch || !state || state.current !== seat)
                    return;
                if (document.querySelector("dialog[open]")) {
                    synchronize();
                    return;
                }
                advance(E.choose(E.view(state, seat)));
            }, 650);
            return;
        }
        if (state.phase === "return") {
            returns = E.bag();
            renderReturns();
            open("return-dialog");
        }
        if (state.phase === "noble") {
            $("noble-choices").innerHTML = E.eligible(state)
                .map((n) => `<button data-noble="${n.id}">${patron(n)}</button>`)
                .join("");
            open("noble-dialog");
        }
    }
    function start(first = 0, seed = Date.now(), count = Number($("player-count").value)) {
        epoch++;
        clearTimeout(timer);
        closeAll();
        state = E.create(seed, first, count);
        $("save-notice").hidden = true;
        selection = [];
        save();
        render();
        synchronize();
    }
    function pickGem(k) {
        if (!isHuman() || !E.colors.includes(k) || !state.bank[k])
            return;
        if (selection.length === 1 && selection[0] === k && state.bank[k] >= 4)
            selection = [k, k];
        else if (selection.includes(k))
            selection = selection.filter((x) => x !== k);
        else {
            if (selection.length === 2 && selection[0] === selection[1])
                selection = [];
            if (selection.length < 3)
                selection.push(k);
        }
        selection.sort((a, b) => E.colors.indexOf(a) - E.colors.indexOf(b));
        render();
    }
    function inspect(id) {
        const c = [...state.market.flat(), ...state.players[0].reserved].find((c) => c.id === id);
        if (!c)
            return;
        selected = c;
        let remainingGold = state.players[0].tokens.gold;
        goldUse = Object.fromEntries(E.colors.map((color) => {
            const use = Math.min(remainingGold, Math.max(0, E.due(state.players[0], c)[color] - state.players[0].tokens[color]));
            remainingGold -= use;
            return [color, use];
        }));
        $("card-detail").innerHTML =
            `${art(c)}<p class="eyebrow">TIER ${c.tier} · ${c.points} PRESTIGE · +1 ${labels[c.color].toUpperCase()} CRAFT</p><h2>${c.name}</h2>${costs(c.cost)}<p>Every purchase permanently reduces future ${labels[c.color]} costs by one.</p>`;
        renderPayment();
        open("card-dialog");
    }
    function selectedPayment() {
        const due = E.due(state.players[0], selected), pay = E.bag();
        E.colors.forEach((color) => {
            pay[color] = due[color] - goldUse[color];
            pay.gold += goldUse[color];
        });
        return pay;
    }
    function renderPayment() {
        const p = state.players[0], d = E.due(p, selected), pay = selectedPayment();
        const enough = E.keys.every((k) => pay[k] <= p.tokens[k]);
        $("payment").innerHTML = `<b>After permanent craft</b>${costs(d)}${E.colors
            .filter((k) => d[k])
            .map((k) => `<label>${labels[k]}: pay ${pay[k]} + ${goldUse[k]} gold<select data-pay="${k}" aria-label="Gold replacing ${labels[k]}">${Array.from({ length: Math.min(d[k], p.tokens.gold) + 1 }, (_, n) => `<option value="${n}" ${goldUse[k] === n ? "selected" : ""}>${n} gold</option>`).join("")}</select></label>`)
            .join("")}<p>${E.total(pay) === 0 ? "Free to build." : `Spend ${E.total(pay) - pay.gold} colored tokens + ${pay.gold} gold (${p.tokens.gold} held).`}</p>`;
        $("buy").disabled = !isHuman() || !enough;
        $("reserve").disabled =
            !isHuman() ||
                p.reserved.length >= 3 ||
                p.reserved.some((c) => c.id === selected.id);
        $("reserve").textContent = state.bank.gold
            ? "Reserve + 1 gold"
            : "Reserve (gold supply empty)";
        $("card-message").textContent = !isHuman()
            ? "You can inspect plans while the Automaton plays."
            : !enough
                ? "You need more gems, or a different gold payment. Reserving keeps this plan for later."
                : "Ready to build. Choose gold substitutions above if you want to save colored tokens.";
    }
    function renderReturns() {
        const p = state.players[0], excess = E.total(p.tokens) - 10, n = E.total(returns);
        $("return-info").textContent =
            `You hold ${E.total(p.tokens)} tokens. Choose exactly ${excess} to return (${n} selected).`;
        $("return-controls").innerHTML = E.keys
            .map((k) => `<div class="return-row"><span>${gem(k)} ${labels[k]} · ${p.tokens[k]} held</span><div><button data-return="${k}" data-delta="-1" aria-label="Return one fewer ${labels[k]}" ${!returns[k] ? "disabled" : ""}>−</button><b>${returns[k]}</b><button data-return="${k}" data-delta="1" aria-label="Return one more ${labels[k]}" ${returns[k] >= p.tokens[k] || n >= excess ? "disabled" : ""}>+</button></div></div>`)
            .join("");
        $("confirm-return").disabled = n !== excess;
    }
    function updateStarters() {
        const previous = Number($("starter").value), count = Number($("player-count").value);
        $("starter").innerHTML = Array.from({ length: count }, (_, seat) => `<option value="${seat}">${seat === 0 ? "You start" : E.playerName(seat) + " starts"}</option>`).join("");
        $("starter").value = String(previous < count ? previous : 0);
    }
    $("player-count").onchange = updateStarters;
    updateStarters();
    $("start").onclick = () => start(Number($("starter").value));
    $("help").onclick = () => open("help-dialog");
    $("restart").onclick = () => open("restart-dialog");
    $("confirm-restart").onclick = () => {
        epoch++;
        clearTimeout(timer);
        closeAll();
        state = null;
        selection = [];
        $("save-notice").hidden = true;
        try {
            localStorage.removeItem(storage);
        }
        catch { }
        render();
        $("start").focus();
    };
    $("replay").onclick = () => {
        open("restart-dialog");
    };
    $("take").onclick = () => {
        if (!$("take").disabled)
            advance({ type: "take", colors: [...selection] });
    };
    $("pass").onclick = () => {
        if (isHuman() && !$("pass").hidden)
            advance({ type: "pass" });
    };
    $("clear").onclick = () => {
        selection = [];
        render();
    };
    $("hint").onclick = () => {
        if (!isHuman())
            return;
        const a = E.choose(E.view(state, 0));
        if (a.type === "take") {
            selection = [...a.colors];
            render();
            $("guidance").textContent =
                "Suggested gems selected. Collect them or choose your own move.";
        }
        else if (a.id) {
            inspect(a.id);
            $("card-message").textContent =
                `Suggested move: ${a.type === "buy" ? "build" : "reserve"} this plan. You choose.`;
        }
    };
    $("buy").onclick = () => {
        if ($("buy").disabled)
            return;
        const pay = selectedPayment();
        $("card-dialog").close();
        advance({ type: "buy", id: selected.id, payment: pay });
    };
    $("reserve").onclick = () => {
        if ($("reserve").disabled)
            return;
        $("card-dialog").close();
        advance({ type: "reserve", id: selected.id });
    };
    $("confirm-return").onclick = () => {
        if ($("confirm-return").disabled)
            return;
        $("return-dialog").close();
        advance({ type: "return", tokens: returns });
    };
    document.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b || b.disabled)
            return;
        if (b.hasAttribute("data-close")) {
            b.closest("dialog").close();
            synchronize();
        }
        if (b.dataset.gem)
            pickGem(b.dataset.gem);
        if (b.dataset.card)
            inspect(b.dataset.card);
        if (b.dataset.deck)
            advance({ type: "reserve", tier: Number(b.dataset.deck) });
        if (b.dataset.return) {
            const color = b.dataset.return, delta = b.dataset.delta;
            returns[color] += Number(delta);
            renderReturns();
            const next = document.querySelector(`[data-return="${color}"][data-delta="${delta}"]`);
            if (!next.disabled)
                next.focus();
            else if (!$("confirm-return").disabled)
                $("confirm-return").focus();
        }
        if (b.dataset.noble) {
            $("noble-dialog").close();
            advance({ type: "noble", id: b.dataset.noble });
        }
    });
    document.addEventListener("change", (e) => {
        const target = e.target;
        if (target.dataset.pay) {
            const color = target.dataset.pay;
            goldUse[color] = Number(target.value);
            renderPayment();
            document.querySelector(`[data-pay="${color}"]`).focus();
        }
    });
    document.querySelectorAll("dialog").forEach((d) => {
        d.addEventListener("cancel", (e) => {
            if (["return-dialog", "noble-dialog"].includes(d.id))
                e.preventDefault();
            else
                setTimeout(synchronize, 0);
        });
    });
    document.addEventListener("keydown", (e) => {
        if (document.querySelector("dialog[open]") ||
            ["INPUT", "SELECT", "TEXTAREA", "BUTTON", "A"].includes(document.activeElement.tagName))
            return;
        if (e.key.toLowerCase() === "h") {
            e.preventDefault();
            open("help-dialog");
        }
        if (/^[1-5]$/.test(e.key)) {
            e.preventDefault();
            pickGem(E.colors[Number(e.key) - 1]);
        }
        if (e.key === "Enter" && !$("take").disabled) {
            e.preventDefault();
            $("take").click();
        }
    });
    function restoreSavedMatch() {
        try {
            const raw = localStorage.getItem(storage), saved = raw ? JSON.parse(raw) : null;
            state = E.restore(saved);
            if (raw) {
                $("save-notice").hidden = false;
                $("save-notice").textContent = state
                    ? `Resumed your ${state.players.length}-player match. New games default to four players.`
                    : "The saved match could not be restored. Start a fresh atelier below.";
                if (state)
                    save();
            }
        }
        catch {
            $("save-notice").hidden = false;
            $("save-notice").textContent =
                "The saved match could not be restored. Start a fresh atelier below.";
        }
    }
    restoreSavedMatch();
    render();
    synchronize();
    // Browser integration tests use the same transitions and dialogs, never a second rules engine.
    if (testing)
        window.PrismTest = {
            getState: () => structuredClone(state),
            start: (seed, first = 0, count = 4) => start(first, seed, count),
            load: (s) => {
                epoch++;
                clearTimeout(timer);
                closeAll();
                state = structuredClone(s);
                selection = [];
                save();
                render();
                synchronize();
            },
            advance,
            restore: () => {
                epoch++;
                clearTimeout(timer);
                closeAll();
                selection = [];
                restoreSavedMatch();
                render();
                synchronize();
            },
            stop: () => {
                epoch++;
                clearTimeout(timer);
            },
        };
})();
