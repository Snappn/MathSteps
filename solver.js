// Step solver: paste a problem (with or without an instruction sentence), see every step.
// Lessons 1-4 (pieces, x / pass, + - pass, parentheses) written by Derrick 10/24.
// Lessons 5-6 (exponents, pasted symbols, negatives, 2(3+4), solving for x) finished by Mark 10/30.
// Lesson 7 (x^2, quadratic equations) finished by Mark 12/4 (morning).
// Lesson 8 (REWRITE): a real expression tree + general polynomial engine, any variable
// names (not just x), and a task detector that reads the instruction sentence ("find
// the slope and y-intercept", "solve for y") to decide what to do. Finished by Mark 12/4.
//
// Architecture (same idea Photomath/Mathway/the open-source "mathsteps" project use):
// text -> tokens -> expression tree -> normalized polynomial (a list of terms, each a
// coefficient and a power for each variable in it) -> a task-specific solving module.
// Trade-off, disclosed: plain arithmetic's steps are coarser now (expand, then combine)
// instead of one step per operator, in exchange for handling any variable name, more
// than one variable, and reading what the problem is actually asking for.

const FUNCS = ["sin", "cos", "tan", "sqrt", "log", "ln"];

// Rounds float noise: 0.1*3 shows 0.3, not 0.30000000000000004.
function clean(n) {
    const r = Math.round(n * 1e10) / 1e10;
    return r === 0 ? 0 : r;
}

// 0.75 -> "3/4" when a small fraction matches exactly, else null.
function asFraction(n) {
    if (Number.isInteger(n)) return null;
    for (let bottom = 2; bottom <= 1000; bottom++) {
        const top = Math.round(n * bottom);
        if (Math.abs(top / bottom - n) < 1e-9) return top + "/" + bottom;
    }
    return null;
}

// ---------- Split the pasted text into "the math" (one or more equations/expressions) ----------
// and "the instruction." A sentence counts as math if every letter-group in it is a single
// letter (a variable) or a known function name, and it has at least one digit/operator/relation
// in it. A sentence can itself hold more than one equation (joined by "and" or a comma) - that's
// how a system of equations shows up.

function splitProblem(raw) {
    const sentences = raw.split(/(?<=[.!?:])\s+|\n+/).map(function (s) { return s.trim(); }).filter(Boolean);
    const mathTexts = [];
    const instructionParts = [];

    function looksMath(piece) {
        const words = piece.split(/\s+/).filter(Boolean);
        return words.length > 0 && words.every(function (w) {
            const letters = w.match(/[a-zA-Z]+/g) || [];
            return letters.every(function (chunk) { return chunk.length === 1 || FUNCS.includes(chunk.toLowerCase()); });
        }) && /[0-9=+\-*/^()<>]/.test(piece);
    }

    sentences.forEach(function (s) {
        const bare = s.replace(/[.!?]+$/, "");
        const pieces = bare.split(/\band\b|,(?=\s*[a-zA-Z0-9])/i).map(function (p) { return p.trim(); }).filter(Boolean);
        if (pieces.length > 0 && pieces.every(looksMath)) {
            pieces.forEach(function (p) { mathTexts.push(p); });
        } else {
            instructionParts.push(s);
        }
    });

    if (mathTexts.length === 0) {
        const last = sentences.length ? sentences[sentences.length - 1].replace(/[.!?]+$/, "") : raw;
        mathTexts.push(last);
        instructionParts.length = 0;
        sentences.slice(0, -1).forEach(function (s) { instructionParts.push(s); });
    }
    return { mathTexts: mathTexts, instructionText: instructionParts.join(" ").toLowerCase() };
}

// ---------- Tokenize the math part ----------

function tokenizeMath(s) {
    const tokens = [];
    let i = 0;
    while (i < s.length) {
        const c = s[i];
        if ("0123456789.".includes(c)) {
            let j = i;
            while (j < s.length && "0123456789.".includes(s[j])) j = j + 1;
            const numStr = s.slice(i, j);
            if ((numStr.match(/\./g) || []).length > 1) throw new Error("\"" + numStr + "\" isn't a number.");
            tokens.push({ t: "num", v: Number(numStr) });
            i = j;
        } else if (/[a-z]/.test(c)) {
            let j = i;
            while (j < s.length && /[a-z]/.test(s[j])) j = j + 1;
            const word = s.slice(i, j);
            if (FUNCS.includes(word) && s[j] === "(") {
                tokens.push({ t: "func", v: word });
            } else {
                for (let k = 0; k < word.length; k++) {
                    if (k > 0) tokens.push({ t: "op", v: "*" });
                    tokens.push({ t: "var", v: word[k] });
                }
            }
            i = j;
        } else if (c === "(") { tokens.push({ t: "lp" }); i = i + 1; }
        else if (c === ")") { tokens.push({ t: "rp" }); i = i + 1; }
        else if (c === "=") { tokens.push({ t: "rel", v: "=" }); i = i + 1; }
        else if (c === "<" || c === ">") {
            let rel = c;
            if (s[i + 1] === "=") { rel = rel + "="; i = i + 1; }
            tokens.push({ t: "rel", v: rel });
            i = i + 1;
        }
        else if ("+-*/^".includes(c)) { tokens.push({ t: "op", v: c }); i = i + 1; }
        else throw new Error("I don't know what \"" + c + "\" means here.");
    }
    return tokens;
}

// 2x, 3(x+1), xy, (1)(2), 2sin(x) all mean multiply: add the * nobody typed.
function insertImplicitMul(tokens) {
    const out = [];
    tokens.forEach(function (tok) {
        if (out.length) {
            const prev = out[out.length - 1];
            const prevEndsValue = prev.t === "num" || prev.t === "var" || prev.t === "rp";
            const curStartsValue = tok.t === "num" || tok.t === "var" || tok.t === "func" || tok.t === "lp";
            if (prevEndsValue && curStartsValue) out.push({ t: "op", v: "*" });
        }
        out.push(tok);
    });
    return out;
}

// A legitimate relation (=, <, >, <=, >=) is never inside parentheses.
function splitRelation(tokens) {
    let depth = 0, idx = -1, rel = null;
    tokens.forEach(function (tok, k) {
        if (tok.t === "lp") depth = depth + 1;
        else if (tok.t === "rp") depth = depth - 1;
        else if (tok.t === "rel" && depth === 0) {
            if (idx !== -1) throw new Error("Only one =, <, or > please.");
            idx = k; rel = tok.v;
        }
    });
    return idx === -1 ? null : { idx: idx, rel: rel };
}

// ---------- Parse tokens into an expression tree (+ - lowest, then * /, then ^, then unary -) ----------

function parseTokens(tokens) {
    let p = 0;
    function peek() { return tokens[p]; }
    function next() { return tokens[p]; /* placeholder, replaced below */ }

    function isOp(tok, v) { return tok !== undefined && tok.t === "op" && tok.v === v; }

    function parseExpr() {
        let node = parseTerm();
        while (isOp(peek(), "+") || isOp(peek(), "-")) {
            const op = tokens[p].v; p = p + 1;
            const rhs = parseTerm();
            node = { k: op === "+" ? "add" : "sub", a: node, b: rhs };
        }
        return node;
    }
    function parseTerm() {
        let node = parseUnary();
        while (isOp(peek(), "*") || isOp(peek(), "/")) {
            const op = tokens[p].v; p = p + 1;
            const rhs = parseUnary();
            node = { k: op === "*" ? "mul" : "div", a: node, b: rhs };
        }
        return node;
    }
    function parseUnary() {
        if (isOp(peek(), "-")) { p = p + 1; return { k: "neg", a: parseUnary() }; }
        if (isOp(peek(), "+")) { p = p + 1; return parseUnary(); }
        return parsePow();
    }
    function parsePow() {
        let node = parseAtom();
        if (isOp(peek(), "^")) {
            p = p + 1;
            const rhs = parseUnary();
            node = { k: "pow", a: node, b: rhs };
        }
        return node;
    }
    function parseAtom() {
        const tok = peek();
        if (!tok) throw new Error("Something's missing. Check for a dangling operator or an empty side.");
        if (tok.t === "num") { p = p + 1; return { k: "num", v: tok.v }; }
        if (tok.t === "var") { p = p + 1; return { k: "var", v: tok.v }; }
        if (tok.t === "func") {
            p = p + 1;
            if (!peek() || peek().t !== "lp") throw new Error(tok.v + " needs ( ) right after it.");
            p = p + 1;
            const arg = parseExpr();
            if (!peek() || peek().t !== "rp") throw new Error("A ( never got closed with a ).");
            p = p + 1;
            return { k: "func", name: tok.v, a: arg };
        }
        if (tok.t === "lp") {
            p = p + 1;
            const node = parseExpr();
            if (!peek() || peek().t !== "rp") throw new Error("A ( never got closed with a ).");
            p = p + 1;
            return node;
        }
        throw new Error("Something unexpected is here — check for a typo.");
    }

    const tree = parseExpr();
    if (p !== tokens.length) throw new Error("There's extra stuff after the expression that doesn't fit.");
    return tree;
}

function exprToString(node) {
    if (node.k === "num") return String(node.v);
    if (node.k === "var") return node.v;
    if (node.k === "neg") return "-" + exprToString(node.a);
    if (node.k === "add") return exprToString(node.a) + "+" + exprToString(node.b);
    if (node.k === "sub") return exprToString(node.a) + "-" + exprToString(node.b);
    if (node.k === "mul") return exprToString(node.a) + "*" + exprToString(node.b);
    if (node.k === "div") return exprToString(node.a) + "/" + exprToString(node.b);
    if (node.k === "pow") return exprToString(node.a) + "^" + exprToString(node.b);
    return node.name + "(" + exprToString(node.a) + ")";
}

// ---------- Polynomial: a list of { coef, powers }, powers like { x: 2, y: 1 } ----------

function negatePoly(poly) {
    return poly.map(function (t) { return { coef: -t.coef, powers: t.powers }; });
}

function termKey(powers) {
    return Object.keys(powers).filter(function (k) { return powers[k] !== 0; }).sort()
        .map(function (k) { return k + "^" + powers[k]; }).join(",");
}

function combineTerms(terms) {
    const map = {};
    const order = [];
    terms.forEach(function (t) {
        const pruned = {};
        Object.keys(t.powers).forEach(function (k) { if (t.powers[k] !== 0) pruned[k] = t.powers[k]; });
        const key = termKey(pruned);
        if (!(key in map)) { map[key] = { coef: 0, powers: pruned }; order.push(key); }
        map[key].coef += t.coef;
    });
    return order.map(function (key) { return map[key]; }).filter(function (t) { return clean(t.coef) !== 0; });
}

function degreeOf(powers) {
    return Object.keys(powers).reduce(function (sum, k) { return sum + powers[k]; }, 0);
}

function polyMultiply(p1, p2) {
    const out = [];
    p1.forEach(function (t1) {
        p2.forEach(function (t2) {
            const powers = Object.assign({}, t1.powers);
            Object.keys(t2.powers).forEach(function (k) { powers[k] = (powers[k] || 0) + t2.powers[k]; });
            out.push({ coef: t1.coef * t2.coef, powers: powers });
        });
    });
    return combineTerms(out);
}

function polyWrap(poly) {
    return poly.length > 1 ? "(" + polyToString(poly) + ")" : polyToString(poly);
}

// Builds the normalized polynomial for a tree node. Emits a "Multiply it out" step
// for genuine FOIL-style products (multi-term times multi-term) as a side effect.
function toPoly(node) {
    if (node.k === "num") return [{ coef: node.v, powers: {} }];
    if (node.k === "var") return [{ coef: 1, powers: { [node.v]: 1 } }];
    if (node.k === "neg") return negatePoly(toPoly(node.a));
    if (node.k === "add") return combineTerms(toPoly(node.a).concat(toPoly(node.b)));
    if (node.k === "sub") return combineTerms(toPoly(node.a).concat(negatePoly(toPoly(node.b))));
    if (node.k === "mul") {
        const pa = toPoly(node.a), pb = toPoly(node.b);
        const result = polyMultiply(pa, pb);
        if (pa.length > 1 && pb.length > 1) {
            addRaw("Multiply it out (FOIL)", polyWrap(pa) + " × " + polyWrap(pb) + " = " + polyToString(result));
        }
        return result;
    }
    if (node.k === "div") {
        const divisor = toPoly(node.b);
        if (divisor.length > 1 || (divisor.length === 1 && Object.keys(divisor[0].powers).length > 0)) {
            throw new Error("Dividing by something with a variable in it isn't something this solver does yet.");
        }
        const d = divisor.length ? divisor[0].coef : 0;
        if (d === 0) throw new Error("Can't divide by 0.");
        return toPoly(node.a).map(function (t) { return { coef: t.coef / d, powers: t.powers }; });
    }
    if (node.k === "pow") {
        const exponentPoly = toPoly(node.b);
        if (exponentPoly.length > 1 || (exponentPoly.length === 1 && Object.keys(exponentPoly[0].powers).length > 0)) {
            throw new Error("An exponent with a variable in it isn't something this solver does yet.");
        }
        const n = exponentPoly.length ? exponentPoly[0].coef : 0;
        if (!Number.isInteger(n)) throw new Error("This solver only handles whole-number powers (0, 1, 2, 3...).");
        const base = toPoly(node.a);
        const baseIsConstant = base.length === 0 || (base.length === 1 && Object.keys(base[0].powers).length === 0);
        if (baseIsConstant) {
            // A plain number to any whole-number power: no expansion, no size cap needed.
            const baseVal = base.length ? base[0].coef : 0;
            if (n < 0 && baseVal === 0) throw new Error("Can't raise 0 to a negative power.");
            const result = Math.pow(baseVal, n);
            if (!isFinite(result)) throw new Error(baseVal + " ^ " + n + " isn't a real number.");
            return [{ coef: result, powers: {} }];
        }
        if (n < 0) throw new Error("A negative power on something with a variable in it isn't something this solver does.");
        if (n > 6) throw new Error("That power is higher than this solver handles for an expression with a variable in it.");
        let result = [{ coef: 1, powers: {} }];
        for (let k = 0; k < n; k++) result = polyMultiply(result, base);
        return result;
    }
    // func (sin/cos/tan/sqrt/log/ln): treated as one atomic piece, so "2sin(x) + 3sin(x)"
    // combines to "5sin(x)", but solving trig equations isn't something this does yet.
    const key = node.name + "(" + exprToString(node.a) + ")";
    return [{ coef: 1, powers: { [key]: 1 } }];
}

function polyVars(poly) {
    const set = {};
    poly.forEach(function (t) { Object.keys(t.powers).forEach(function (k) { if (!k.includes("(")) set[k] = true; }); });
    return Object.keys(set).sort();
}

function coefText(coef) {
    const c = clean(coef);
    if (Number.isInteger(c)) return String(c);
    const f = asFraction(c);
    return f || String(c);
}

function termToString(t) {
    const coef = clean(t.coef);
    const varKeys = Object.keys(t.powers).filter(function (k) { return t.powers[k] !== 0; })
        .sort(function (a, b) { return t.powers[b] - t.powers[a] || (a < b ? -1 : 1); });
    if (varKeys.length === 0) return coefText(coef);
    const varText = varKeys.map(function (k) {
        const p = t.powers[k];
        if (p === 1) return k;
        if (p === 2) return k + "²";
        if (p === 3) return k + "³";
        return k + "^" + p;
    }).join("");
    if (coef === 1) return varText;
    if (coef === -1) return "-" + varText;
    const fraction = asFraction(coef);
    return (fraction ? "(" + fraction + ")" : String(coef)) + varText;
}

function sortedTerms(poly) {
    return poly.slice().sort(function (t1, t2) {
        const d = degreeOf(t2.powers) - degreeOf(t1.powers);
        if (d !== 0) return d;
        const k1 = termKey(t1.powers), k2 = termKey(t2.powers);
        return k1 < k2 ? -1 : k1 > k2 ? 1 : 0;
    });
}

function polyToString(poly) {
    const terms = sortedTerms(poly);
    if (terms.length === 0) return "0";
    let out = termToString(terms[0]);
    for (let i = 1; i < terms.length; i++) {
        const text = termToString(terms[i]);
        out += text.charAt(0) === "-" ? " - " + text.slice(1) : " + " + text;
    }
    return out;
}

// ---------- Task detection: read the instruction sentence, or infer from the equation ----------

function detectTask(instructionText, vars) {
    if (/slope/.test(instructionText) && /y-?\s*intercept/.test(instructionText)) return { type: "slope-intercept" };
    const solveFor = instructionText.match(/solve for ([a-z])\b/);
    if (solveFor) return { type: "solve", variable: solveFor[1] };
    if (vars.length === 0) return { type: "simplify" };
    if (vars.length === 1) return { type: "solve", variable: vars[0] };
    return { type: "ambiguous", vars: vars };
}

// ---------- Quadratic equations: Av^2 + Bv + C = 0, A != 0 (v is whichever variable) ----------

function gcdPair(x, y) {
    x = Math.abs(Math.round(x));
    y = Math.abs(Math.round(y));
    while (y) {
        const t = y;
        y = x % y;
        x = t;
    }
    return x || 1;
}

function factorPairsOf(n) {
    const pairs = [];
    const a = Math.abs(n);
    for (let i = 1; i * i <= a; i++) {
        if (a % i !== 0) continue;
        const j = a / i;
        if (n > 0) pairs.push([i, j], [-i, -j]);
        else pairs.push([i, -j], [-i, j]);
    }
    return pairs;
}

function factorText(p, q, v) {
    return "(" + termToString({ coef: p, powers: { [v]: 1 } }) + (q >= 0 ? " + " + clean(q) : " - " + clean(-q)) + ")";
}

function rootText(v, x) {
    x = clean(x);
    const fraction = asFraction(x);
    return v + " = " + x + (fraction ? "  (= " + fraction + ")" : "");
}

function solveQuadraticZero(A, B, C, v) {
    const whole = Number.isInteger(A) && Number.isInteger(B) && Number.isInteger(C);
    if (whole) {
        let gcf = gcdPair(gcdPair(A, B), C) || 1;
        if (A < 0) gcf = -gcf;
        const a2 = A / gcf, b2 = B / gcf, c2 = C / gcf;
        const front = gcf === 1 ? "" : gcf === -1 ? "-" : String(gcf);

        if (c2 === 0) {
            addRaw("Factor out " + v, front + v + factorText(a2, b2, v) + " = 0");
            const x2 = clean(-b2 / a2);
            addRaw("Set " + v + " = 0", v + " = 0");
            addRaw("Set " + factorText(a2, b2, v) + " = 0", rootText(v, x2));
            return x2 === 0 ? "One answer: " + v + " = 0." : v + " = 0  or  " + rootText(v, x2);
        }

        const pair = factorPairsOf(a2 * c2).find(function (pr) { return pr[0] + pr[1] === b2; });
        if (pair) {
            const m = pair[0], n = pair[1];
            const g1 = gcdPair(a2, m);
            const p = a2 / g1, q = m / g1, k = n / p;
            addRaw("Factor it (AC method)", front + factorText(p, q, v) + factorText(g1, k, v) + " = 0");
            const x1 = clean(-q / p), x2 = clean(-k / g1);
            addRaw("Set " + factorText(p, q, v) + " = 0", rootText(v, x1));
            addRaw("Set " + factorText(g1, k, v) + " = 0", rootText(v, x2));
            return x1 === x2 ? "One answer: " + rootText(v, x1) + "." : rootText(v, x1) + "  or  " + rootText(v, x2);
        }
        addRaw("Try to factor", "No whole-number pair works");
    }

    const disc = clean(B * B - 4 * A * C);
    addRaw("Discriminant: b² - 4ac", clean(B) + "² - 4(" + clean(A) + ")(" + clean(C) + ") = " + disc);
    if (disc < 0) {
        addRaw("Negative discriminant", "No real solutions");
        return "No real solutions (the discriminant is negative).";
    }
    const root = Math.sqrt(disc);
    const rootIsWhole = Number.isInteger(root);
    const rootShown = rootIsWhole ? String(root) : "√" + disc;
    addRaw(v + " = (-b ± √discriminant) / 2a", v + " = (" + -clean(B) + " ± " + rootShown + ") / " + clean(2 * A));
    const x1 = clean((-B + root) / (2 * A)), x2 = clean((-B - root) / (2 * A));
    if (disc === 0) {
        addRaw("Answer", rootText(v, x1));
        return "One answer: " + rootText(v, x1) + ".";
    }
    addRaw("Do + and - separately" + (rootIsWhole ? "" : " (as decimals)"), rootText(v, x1) + "  or  " + rootText(v, x2));
    const exactText = rootIsWhole ? "" : "  (exact: " + v + " = (" + -clean(B) + " ± √" + disc + ") / " + clean(2 * A) + ")";
    return rootText(v, x1) + "  or  " + rootText(v, x2) + exactText;
}

// ---------- Degree 3-4: rational root theorem + synthetic division down to a quadratic ----------

function wholeFactorsOf(n) {
    n = Math.abs(Math.round(n));
    if (n === 0) return [1];
    const out = [];
    for (let i = 1; i <= n; i++) if (n % i === 0) out.push(i);
    return out;
}

function evalPolyCoeffs(coeffs, x) {
    return coeffs.reduce(function (sum, c, i) { return sum + c * Math.pow(x, i); }, 0);
}

// coeffs ascending, index = power of v. Returns the quotient after dividing by (v - root).
function syntheticDivide(coeffsAscending, root) {
    const desc = coeffsAscending.slice().reverse();
    const resultDesc = [desc[0]];
    for (let i = 1; i < desc.length; i++) resultDesc.push(desc[i] + resultDesc[i - 1] * root);
    resultDesc.pop(); // the remainder, expected ~0
    return resultDesc.reverse();
}

function trimLeadingZeros(coeffs) {
    const out = coeffs.slice();
    while (out.length > 1 && clean(out[out.length - 1]) === 0) out.pop();
    return out;
}

function polyFromCoeffs(coeffs, v) {
    const terms = coeffs.map(function (c, i) { return { coef: c, powers: i === 0 ? {} : { [v]: i } }; })
        .filter(function (t) { return clean(t.coef) !== 0; });
    return polyToString(terms.length ? terms : [{ coef: 0, powers: {} }]);
}

function finalizeRoots(collected, v) {
    const unique = Array.from(new Set(collected.map(function (r) { return clean(r); })));
    const texts = unique.map(function (r) { return rootText(v, r); });
    if (texts.length === 1) { addRaw("Answer", texts[0]); return "One answer: " + texts[0] + "."; }
    addRaw("All answers", texts.join("  or  "));
    return texts.join("  or  ");
}

function finalizeQuadraticRoots(A, B, C, v, collected) {
    addRaw("Remaining quadratic factor", polyFromCoeffs([C, B, A], v) + " = 0");
    const disc = clean(B * B - 4 * A * C);
    if (disc < 0) {
        if (collected.length === 0) {
            addRaw("Negative discriminant", "no real solutions from this factor");
            return "No real solutions (the discriminant is negative).";
        }
        return finalizeRoots(collected, v) + "  (the remaining quadratic factor has no real roots)";
    }
    const root = Math.sqrt(disc);
    collected.push(clean((-B + root) / (2 * A)), clean((-B - root) / (2 * A)));
    return finalizeRoots(collected, v);
}

// No general algebraic formula exists for degree 5+ (Abel-Ruffini theorem), and not every
// cubic/quartic has a rational root — both are real math limits, not missing code. This
// numerical fallback (scan for sign changes, then bisect) still finds the real roots; it's
// just an approximation instead of an exact factorization.
function findRealRootsNumerically(coeffs) {
    function f(x) { return evalPolyCoeffs(coeffs, x); }
    const lo = -200, hi = 200, steps = 4000;
    const dx = (hi - lo) / steps;
    const roots = [];
    let prevX = lo, prevY = f(lo);
    for (let i = 1; i <= steps; i++) {
        const x = lo + i * dx;
        const y = f(x);
        if (prevY === 0) roots.push(prevX);
        else if (prevY * y < 0) {
            let a = prevX, b = x, fa = prevY;
            for (let iter = 0; iter < 60; iter++) {
                const mid = (a + b) / 2, fm = f(mid);
                if (Math.abs(fm) < 1e-12) { a = b = mid; break; }
                if (fa * fm < 0) b = mid; else { a = mid; fa = fm; }
            }
            roots.push(clean((a + b) / 2));
        }
        prevX = x; prevY = y;
    }
    const unique = [];
    roots.forEach(function (r) { if (!unique.some(function (u) { return Math.abs(u - r) < 1e-4; })) unique.push(r); });
    return unique;
}

function solvePolynomialZero(coeffsIn, v, collected) {
    collected = collected || [];
    const coeffs = trimLeadingZeros(coeffsIn);
    const deg = coeffs.length - 1;

    if (deg === 0) {
        if (collected.length === 0) return clean(coeffs[0]) === 0 ? "True for every " + v + "." : "That's false, so there's no solution.";
        return finalizeRoots(collected, v);
    }
    if (deg === 1) {
        collected.push(clean(-coeffs[0] / coeffs[1]));
        return finalizeRoots(collected, v);
    }
    if (deg === 2) return finalizeQuadraticRoots(coeffs[2], coeffs[1], coeffs[0], v, collected);

    if (clean(coeffs[0]) === 0) {
        addRaw("Factor out " + v, v + " × (a degree-" + (deg - 1) + " factor) = 0");
        collected.push(0);
        return solvePolynomialZero(coeffs.slice(1), v, collected);
    }

    const allWhole = coeffs.every(function (c) { return Number.isInteger(c); });
    let root;
    if (allWhole) {
        const pFactors = wholeFactorsOf(coeffs[0]), qFactors = wholeFactorsOf(coeffs[deg]);
        const candidates = [];
        pFactors.forEach(function (p) { qFactors.forEach(function (q) { candidates.push(p / q, -p / q); }); });
        const unique = Array.from(new Set(candidates.map(function (c) { return clean(c); })));
        root = unique.find(function (c) { return Math.abs(evalPolyCoeffs(coeffs, c)) < 1e-6; });
    }

    if (root !== undefined) {
        addRaw("Try a rational root (rational root theorem)", v + " = " + root + " works");
        collected.push(root);
        const quotient = syntheticDivide(coeffs, root);
        addRaw("Divide out (" + v + (root >= 0 ? " - " + root : " + " + (-root)) + ")", polyFromCoeffs(quotient, v) + " = 0");
        return solvePolynomialZero(quotient, v, collected);
    }

    const numericRoots = findRealRootsNumerically(coeffs);
    if (numericRoots.length === 0) {
        if (collected.length > 0) return finalizeRoots(collected, v) + "  (no further real roots found in the remaining degree-" + deg + " factor)";
        return "No real roots found for this degree-" + deg + " equation.";
    }
    addRaw("No whole-number/fraction root — searching numerically", numericRoots.length + " real root(s) found: " + numericRoots.join(", "));
    numericRoots.forEach(function (r) { collected.push(r); });
    return finalizeRoots(collected, v) + "  (numeric — this doesn't factor into exact whole/simple-fraction pieces)";
}

// ---------- Basic trig equations: sin(expr) = k, cos(expr) = k, tan(expr) = k, ----------
// where expr is linear in exactly one variable (v itself, or something like 2v+1).

function solveTrigEquation(func, argText, k, mathText) {
    addRaw("The equation", mathText);

    const argPoly = toPoly(parseTokens(insertImplicitMul(tokenizeMath(argText))));
    const argVars = polyVars(argPoly);
    if (argVars.length !== 1) {
        return "This solver handles " + func + "(...) with exactly one letter inside (like " + func + "(x) or " + func + "(2x+1)), not "
            + (argVars.length === 0 ? "a plain number" : argVars.join(", ")) + ".";
    }
    const v = argVars[0];
    const degV = argPoly.reduce(function (m, t) { return Math.max(m, t.powers[v] || 0); }, 0);
    if (degV > 1) return "The inside of " + func + "(...) needs to be linear in " + v + " (like " + v + " or 2" + v + " + 1), not " + v + "^" + degV + ".";

    const a = argPoly.filter(function (t) { return t.powers[v] === 1; }).reduce(function (s, t) { return s + t.coef; }, 0);
    const b = argPoly.filter(function (t) { return !t.powers[v]; }).reduce(function (s, t) { return s + t.coef; }, 0);
    const compound = !(a === 1 && b === 0);

    if ((func === "sin" || func === "cos") && Math.abs(k) > 1) {
        return func + "(...) can never be " + k + " — " + func + " only ranges from -1 to 1.";
    }
    const inverse = { sin: Math.asin, cos: Math.acos, tan: Math.atan }[func];
    const principalRad = inverse(k);
    if (principalRad === undefined || Number.isNaN(principalRad)) return func + "(...) = " + k + " has no real solution.";
    const principalDeg = clean(principalRad * 180 / Math.PI);

    const argShown = argPoly.length ? polyToString(argPoly) : "0";
    if (compound) addRaw("Let u = " + argShown, "solve " + func + "(u) = " + k + " first");
    addRaw("Take the inverse " + func, (compound ? "u" : v) + " = " + func + "⁻¹(" + k + ")  ≈  " + principalDeg + "°");

    function branchFor(uDeg, period) {
        const vVal = clean((uDeg - b) / a);
        const periodV = clean(Math.abs(period / a));
        return v + " = " + vVal + "° + " + periodV + "°n";
    }

    let results;
    if (func === "sin") results = [branchFor(principalDeg, 360), branchFor(clean(180 - principalDeg), 360)];
    else if (func === "cos") results = [branchFor(principalDeg, 360), branchFor(-principalDeg, 360)];
    else results = [branchFor(principalDeg, 180)];
    results = Array.from(new Set(results));

    addRaw("General solution (n = any integer)", results.join("   or   "));
    return "Principal: " + v + " ≈ " + clean((principalDeg - b) / a) + "°.  General solution: " + results.join("   or   ");
}

// ---------- "Solve for <v>" (any number of other variables, v to the 1st or 2nd power) ----------

function solveForVariable(leftPoly, rightPoly, v) {
    const hadV = leftPoly.concat(rightPoly).some(function (t) { return t.powers[v]; });
    if (!hadV) return "There's no \"" + v + "\" in this equation to solve for.";

    const diff = combineTerms(leftPoly.concat(negatePoly(rightPoly)));
    const degreesSeen = {};
    diff.forEach(function (t) { if (t.powers[v]) degreesSeen[t.powers[v]] = true; });
    const degrees = Object.keys(degreesSeen).map(Number);
    const maxDeg = degrees.length ? Math.max.apply(null, degrees) : 0;

    if (maxDeg === 0) {
        // The v's cancelled out entirely.
        addRaw("The " + v + "'s cancelled", "0 = " + polyToString(diff));
        if (polyVars(diff).length === 0) {
            const c = clean(diff.length ? diff[0].coef : 0);
            return c === 0 ? "True for every " + v + ": any number works." : "That's false, so there's no solution.";
        }
        return "After " + v + " cancels, this is left: 0 = " + polyToString(diff) + ".";
    }

    // A term where v^2 or higher multiplies another letter needs a symbolic square root of a
    // multivariate expression, which doesn't always exist in closed form - a real math limit.
    const highCrossTerm = diff.find(function (t) {
        if ((t.powers[v] || 0) < 2) return false;
        return Object.keys(t.powers).some(function (k) { return k !== v && t.powers[k]; });
    });
    if (highCrossTerm) {
        const other = Object.keys(highCrossTerm.powers).find(function (k) { return k !== v; });
        return "This solver doesn't handle " + v + "² or higher multiplied together with " + other + " (that needs a symbolic square root that doesn't always exist).";
    }

    addRaw("Move everything to one side", polyToString(diff) + " = 0");

    if (maxDeg >= 3) {
        const anyCross = diff.some(function (t) {
            if (!t.powers[v]) return false;
            return Object.keys(t.powers).some(function (k) { return k !== v && t.powers[k]; });
        });
        if (anyCross) return "This solver doesn't handle a degree-" + maxDeg + " equation where " + v + " is multiplied together with another letter.";
        const coeffs = [];
        for (let p = 0; p <= maxDeg; p++) {
            coeffs.push(diff.filter(function (t) { return (t.powers[v] || 0) === p; }).reduce(function (s, t) { return s + t.coef; }, 0));
        }
        return solvePolynomialZero(coeffs, v);
    }

    if (maxDeg === 2) {
        const anyCross = diff.some(function (t) {
            if (!t.powers[v]) return false;
            return Object.keys(t.powers).some(function (k) { return k !== v && t.powers[k]; });
        });
        if (anyCross) return "This solver doesn't handle a squared equation where " + v + " is multiplied together with another letter.";
        const A = diff.filter(function (t) { return t.powers[v] === 2; }).reduce(function (s, t) { return s + t.coef; }, 0);
        const B = diff.filter(function (t) { return t.powers[v] === 1; }).reduce(function (s, t) { return s + t.coef; }, 0);
        const C = diff.filter(function (t) { return !t.powers[v]; }).reduce(function (s, t) { return s + t.coef; }, 0);
        return solveQuadraticZero(A, B, C, v);
    }

    // maxDeg === 1: the coefficient of v can itself be an expression in other letters
    // (like xy = 8, solving for y - the coefficient of y is x), shown as a fraction.
    const coefPoly = diff.filter(function (t) { return t.powers[v] === 1; }).map(function (t) {
        const powers = Object.assign({}, t.powers);
        delete powers[v];
        return { coef: t.coef, powers: powers };
    });
    const rest = diff.filter(function (t) { return !t.powers[v]; });
    const restNeg = negatePoly(rest);
    const coefIsPlainNumber = coefPoly.length <= 1 && (coefPoly.length === 0 || Object.keys(coefPoly[0].powers).length === 0);

    if (coefIsPlainNumber) {
        const coefV = coefPoly.length ? coefPoly[0].coef : 0;
        const vTermText = termToString({ coef: coefV, powers: { [v]: 1 } });
        addRaw("Move everything except " + v + " to the other side", vTermText + " = " + polyToString(restNeg));
        const solved = restNeg.map(function (t) { return { coef: t.coef / coefV, powers: t.powers }; });
        if (clean(coefV) !== 1) addRaw("Divide both sides by " + clean(coefV), v + " = " + polyToString(solved));
        const finalText = v + " = " + polyToString(solved);
        addRaw("Answer", finalText);
        return finalText;
    }

    const coefDisplay = coefPoly.length > 1 ? "(" + polyToString(coefPoly) + ")" : polyToString(coefPoly);
    const numDisplay = restNeg.length > 1 ? "(" + polyToString(restNeg) + ")" : polyToString(restNeg);
    addRaw("Move everything with " + v + " to one side", coefDisplay + v + " = " + polyToString(restNeg));
    const finalText = v + " = " + numDisplay + " / " + coefDisplay;
    addRaw("Divide both sides by " + coefDisplay, finalText);
    return finalText;
}

// ---------- "Find the slope and y-intercept" (a line, solved for y) ----------

function solveSlopeIntercept(leftPoly, rightPoly, vars) {
    if (!vars.includes("y")) return "I don't see a \"y\" in this equation, so there's no slope/y-intercept to find.";
    const diff = combineTerms(leftPoly.concat(negatePoly(rightPoly)));
    if (diff.some(function (t) { return t.powers.y >= 2; })) {
        return "This only works for a straight line (y to the 1st power), not y².";
    }
    const cross = diff.find(function (t) {
        return t.powers.y === 1 && Object.keys(t.powers).some(function (k) { return k !== "y" && t.powers[k]; });
    });
    if (cross) return "This solver doesn't handle a term where y multiplies another letter.";

    addRaw("Move everything to one side", polyToString(diff) + " = 0");
    const coefY = diff.filter(function (t) { return t.powers.y === 1; }).reduce(function (s, t) { return s + t.coef; }, 0);
    const rest = diff.filter(function (t) { return !t.powers.y; });
    const restNeg = negatePoly(rest);
    addRaw("Move everything except y to the other side", termToString({ coef: coefY, powers: { y: 1 } }) + " = " + polyToString(restNeg));
    const solved = restNeg.map(function (t) { return { coef: t.coef / coefY, powers: t.powers }; });
    if (clean(coefY) !== 1) addRaw("Divide both sides by " + clean(coefY), "y = " + polyToString(solved));
    addRaw("Slope-intercept form", "y = " + polyToString(solved));

    const xTerm = solved.find(function (t) { return t.powers.x === 1 && Object.keys(t.powers).length === 1; });
    const constTerm = solved.find(function (t) { return Object.keys(t.powers).length === 0; });
    const slope = clean(xTerm ? xTerm.coef : 0);
    const intercept = clean(constTerm ? constTerm.coef : 0);
    const slopeFraction = asFraction(slope), interceptFraction = asFraction(intercept);
    addRaw("Slope (the x coefficient)", String(slope) + (slopeFraction ? "  (= " + slopeFraction + ")" : ""));
    addRaw("y-intercept (the constant — point (0, " + intercept + "))", String(intercept) + (interceptFraction ? "  (= " + interceptFraction + ")" : ""));
    return "Slope = " + slope + (slopeFraction ? " (" + slopeFraction + ")" : "")
        + ",  y-intercept = " + intercept + (interceptFraction ? " (" + interceptFraction + ")" : "")
        + "  →  y = " + polyToString(solved);
}

// ---------- Linear inequalities: one variable, <, >, <=, or >= ----------

function flipRel(rel) {
    return { "<": ">", "<=": ">=", ">": "<", ">=": "<=" }[rel];
}

function solveInequality(leftPoly, rightPoly, rel, vars, instructionText) {
    if (vars.length === 0) return "There's no letter in this inequality to solve for.";
    const solveFor = (instructionText || "").match(/solve for ([a-z])\b/);
    let v;
    if (solveFor && vars.includes(solveFor[1])) v = solveFor[1];
    else if (vars.length === 1) v = vars[0];
    else return "This inequality has more than one letter (" + vars.join(", ") + "). Try adding a line like \"solve for " + vars[0] + ".\"";

    const diff = combineTerms(leftPoly.concat(negatePoly(rightPoly)));
    const maxDeg = diff.reduce(function (m, t) { return Math.max(m, t.powers[v] || 0); }, 0);
    if (maxDeg === 0) return "There's no \"" + v + "\" in this inequality to solve for.";
    if (maxDeg >= 2) return "This solver handles linear inequalities only (" + v + " to the 1st power), not " + v + "^" + maxDeg + ".";

    // Dividing an inequality by an expression of unknown sign is undecidable (don't know
    // whether to flip it) without case-splitting on that sign - a real math limit here.
    const crossTerm = diff.find(function (t) {
        if (!t.powers[v]) return false;
        return Object.keys(t.powers).some(function (k) { return k !== v && t.powers[k]; });
    });
    if (crossTerm) {
        const other = Object.keys(crossTerm.powers).find(function (k) { return k !== v; });
        return "Dividing this inequality by " + other + " isn't safe here — whether to flip the sign depends on whether " + other + " is positive or negative, which isn't known.";
    }

    addRaw("Move everything to one side", polyToString(diff) + " " + rel + " 0");
    const coefV = diff.filter(function (t) { return t.powers[v] === 1; }).reduce(function (s, t) { return s + t.coef; }, 0);
    const rest = diff.filter(function (t) { return !t.powers[v]; });
    const restNeg = negatePoly(rest);
    addRaw("Move everything except " + v + " to the other side", termToString({ coef: coefV, powers: { [v]: 1 } }) + " " + rel + " " + polyToString(restNeg));

    const solved = restNeg.map(function (t) { return { coef: t.coef / coefV, powers: t.powers }; });
    let finalRel = rel;
    if (clean(coefV) !== 1) {
        if (coefV < 0) {
            finalRel = flipRel(rel);
            addRaw("Divide by " + clean(coefV) + " — NEGATIVE, so flip " + rel + " to " + finalRel, v + " " + finalRel + " " + polyToString(solved));
        } else {
            addRaw("Divide both sides by " + clean(coefV), v + " " + rel + " " + polyToString(solved));
        }
    }

    if (polyVars(solved).length > 0) {
        const finalText = v + " " + finalRel + " " + polyToString(solved);
        addRaw("Answer", finalText);
        return finalText;
    }

    const x = clean(solved.length ? solved[0].coef : 0);
    const fraction = asFraction(x);
    const included = finalRel === "<=" || finalRel === ">=";
    const goesLeft = finalRel === "<" || finalRel === "<=";
    const interval = goesLeft ? "(-∞, " + x + (included ? "]" : ")") : (included ? "[" : "(") + x + ", ∞)";
    addRaw("Interval notation", interval);
    addRaw("On a number line", (included ? "filled" : "open") + " dot at " + x + ", shade " + (goesLeft ? "left" : "right"));

    return v + " " + finalRel + " " + x + (fraction ? "  (= " + fraction + ")" : "") + "   →   " + interval;
}

// ---------- A system of 2 linear equations in 2 unknowns ----------

function solveSystem(diff1, diff2, v1, v2) {
    function coefOf(diff, v) { return diff.filter(function (t) { return t.powers[v] === 1 && Object.keys(t.powers).length === 1; }).reduce(function (s, t) { return s + t.coef; }, 0); }
    function constOf(diff) { return diff.filter(function (t) { return Object.keys(t.powers).length === 0; }).reduce(function (s, t) { return s + t.coef; }, 0); }

    const a1 = coefOf(diff1, v1), b1 = coefOf(diff1, v2), rhs1 = -constOf(diff1);
    const a2 = coefOf(diff2, v1), b2 = coefOf(diff2, v2), rhs2 = -constOf(diff2);

    function standardForm(a, v1n, b, v2n, rhs) {
        return termToString({ coef: a, powers: { [v1n]: 1 } }) + (b >= 0 ? " + " : " - ") + termToString({ coef: Math.abs(b), powers: { [v2n]: 1 } }) + " = " + clean(rhs);
    }
    addRaw("Equation 1 (standard form)", standardForm(a1, v1, b1, v2, rhs1));
    addRaw("Equation 2 (standard form)", standardForm(a2, v1, b2, v2, rhs2));

    const D = clean(a1 * b2 - a2 * b1);
    if (D === 0) {
        const check = clean(rhs1 * b2 - rhs2 * b1);
        if (check === 0) {
            addRaw("Both equations describe the same line", "infinitely many solutions");
            return "Infinitely many solutions (the two equations are the same line).";
        }
        addRaw("The lines are parallel", "no " + v1 + "/" + v2 + " pair works for both");
        return "No solution (the lines are parallel).";
    }

    addRaw("Multiply Eq 1 by " + clean(b2) + ", Eq 2 by " + clean(b1),
        clean(a1 * b2) + v1 + " + " + clean(b1 * b2) + v2 + " = " + clean(rhs1 * b2)
        + "   and   " + clean(a2 * b1) + v1 + " + " + clean(b1 * b2) + v2 + " = " + clean(rhs2 * b1));
    addRaw("Subtract to eliminate " + v2, clean(D) + v1 + " = " + clean(rhs1 * b2 - rhs2 * b1));
    const x1 = clean((rhs1 * b2 - rhs2 * b1) / D);
    const f1 = asFraction(x1);
    addRaw(v1 + " =", v1 + " = " + x1 + (f1 ? "  (= " + f1 + ")" : ""));

    const back = b1 !== 0 ? { a: a1, b: b1, rhs: rhs1, label: "Equation 1" } : { a: a2, b: b2, rhs: rhs2, label: "Equation 2" };
    if (back.b === 0) return v1 + " = " + x1 + (f1 ? " (" + f1 + ")" : "") + ", but " + v2 + " couldn't be isolated from either equation — check the system.";
    const x2 = clean((back.rhs - back.a * x1) / back.b);
    const f2 = asFraction(x2);
    addRaw("Substitute " + v1 + " = " + x1 + " into " + back.label, clean(back.a) + "(" + x1 + ") + " + clean(back.b) + v2 + " = " + clean(back.rhs));
    addRaw(v2 + " =", v2 + " = " + x2 + (f2 ? "  (= " + f2 + ")" : ""));

    return v1 + " = " + x1 + (f1 ? " (" + f1 + ")" : "") + ",  " + v2 + " = " + x2 + (f2 ? " (" + f2 + ")" : "");
}

// ---------- A system of 3+ linear equations in that many unknowns (Gauss-Jordan) ----------

function solveLinearSystemN(diffs, vars) {
    const n = vars.length;
    const matrix = diffs.map(function (diff) {
        const row = vars.map(function (v) {
            return diff.filter(function (t) { return t.powers[v] === 1; }).reduce(function (s, t) { return s + t.coef; }, 0);
        });
        const k = diff.filter(function (t) { return Object.keys(t.powers).length === 0; }).reduce(function (s, t) { return s + t.coef; }, 0);
        row.push(-k);
        return row;
    });

    const m = matrix.map(function (row) { return row.slice(); });
    for (let col = 0; col < n; col++) {
        let pivotRow = col;
        for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivotRow][col])) pivotRow = r;
        if (Math.abs(m[pivotRow][col]) < 1e-9) continue;
        if (pivotRow !== col) { const tmp = m[col]; m[col] = m[pivotRow]; m[pivotRow] = tmp; }
        const pivotVal = m[col][col];
        for (let r = 0; r < n; r++) {
            if (r === col) continue;
            const factor = m[r][col] / pivotVal;
            if (factor === 0) continue;
            for (let c = col; c <= n; c++) m[r][c] -= factor * m[col][c];
        }
    }

    for (let i = 0; i < n; i++) {
        const rowCoefsAllZero = vars.every(function (v, c) { return Math.abs(m[i][c]) < 1e-9; });
        if (rowCoefsAllZero) {
            if (Math.abs(m[i][n]) > 1e-9) {
                addRaw("Row-reduce (Gaussian elimination)", "a row reduces to 0 = " + clean(m[i][n]) + " — contradiction");
                return "No solution (the equations contradict each other).";
            }
            addRaw("Row-reduce (Gaussian elimination)", "a row reduces to 0 = 0 — one equation is a combination of the others");
            return "Infinitely many solutions (one equation is a combination of the others).";
        }
    }

    addRaw("Row-reduce (Gaussian elimination)", "diagonalized — each letter isolated on its own");
    const values = vars.map(function (v, i) { return clean(m[i][n] / m[i][i]); });
    values.forEach(function (val, i) {
        const f = asFraction(val);
        addRaw(vars[i] + " =", vars[i] + " = " + val + (f ? "  (= " + f + ")" : ""));
    });
    return vars.map(function (v, i) { const f = asFraction(values[i]); return v + " = " + values[i] + (f ? " (" + f + ")" : ""); }).join(",  ");
}

// ---------- Showing the steps ----------

function addRaw(label, math) {
    const li = document.createElement("li");
    const text = document.createElement("div");

    const what = document.createElement("span");
    what.className = "step-label";
    what.textContent = label;

    const shown = document.createElement("span");
    shown.className = "step-math";
    shown.textContent = math;

    text.appendChild(what);
    text.appendChild(shown);
    li.appendChild(text);
    document.getElementById("steps").appendChild(li);
}

function normalizeMath(text) {
    const normalized = text.toLowerCase()
        .replace(/[×·]/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-")
        .replace(/²/g, "^2").replace(/³/g, "^3").replace(/√/g, "sqrt")
        .replace(/≤/g, "<=").replace(/≥/g, ">=")
        .replace(/\s+/g, "").replace(/[.!?]+$/, "");
    if (!/[0-9a-z]/.test(normalized)) {
        throw new Error("I couldn't find a math expression in that — paste the actual equation or expression, like 6x - 9y = 54.");
    }
    return normalized;
}

function parseSide(tokens) {
    if (tokens.length === 0) throw new Error("One side of the equation is empty.");
    return toPoly(parseTokens(tokens));
}

function runSystem(mathTexts) {
    const diffs = [];
    mathTexts.forEach(function (mt) {
        const tokens = insertImplicitMul(tokenizeMath(normalizeMath(mt)));
        const relInfo = splitRelation(tokens);
        if (!relInfo) throw new Error("\"" + mt + "\" doesn't look like an equation.");
        if (relInfo.rel !== "=") throw new Error("This solver handles systems of equations (=), not inequalities, for now.");
        const leftPoly = parseSide(tokens.slice(0, relInfo.idx)), rightPoly = parseSide(tokens.slice(relInfo.idx + 1));
        addRaw("Equation", polyToString(leftPoly) + " = " + polyToString(rightPoly));
        diffs.push(combineTerms(leftPoly.concat(negatePoly(rightPoly))));
    });

    const allVars = Array.from(new Set(diffs.reduce(function (acc, d) { return acc.concat(polyVars(d)); }, []))).sort();
    if (allVars.length !== diffs.length) {
        return "A system needs the same number of equations as letters to solve directly; this has " + diffs.length + " equation(s) and "
            + (allVars.length ? allVars.length + " letter(s) (" + allVars.join(", ") + ")" : "no letters") + ".";
    }

    const nonLinear = diffs.some(function (d) {
        return d.some(function (t) {
            const keys = Object.keys(t.powers).filter(function (k) { return t.powers[k]; });
            return keys.some(function (k) { return t.powers[k] >= 2; }) || keys.length >= 2;
        });
    });
    if (nonLinear) return "This system isn't linear (found a squared term or two letters multiplied together) — this solver only does linear systems.";

    if (allVars.length === 2) return solveSystem(diffs[0], diffs[1], allVars[0], allVars[1]);
    return solveLinearSystemN(diffs, allVars);
}

function runSolver(rawText) {
    const split = splitProblem(rawText);
    const mathTexts = split.mathTexts, instructionText = split.instructionText;

    if (mathTexts.length >= 2) return runSystem(mathTexts);

    const mathText = mathTexts[0];
    const normalized = normalizeMath(mathText);

    const trigForward = normalized.match(/^(sin|cos|tan)\(([^()]+)\)=(-?[0-9]*\.?[0-9]+)$/);
    const trigBackward = !trigForward && normalized.match(/^(-?[0-9]*\.?[0-9]+)=(sin|cos|tan)\(([^()]+)\)$/);
    if (trigForward) return solveTrigEquation(trigForward[1], trigForward[2], Number(trigForward[3]), mathText);
    if (trigBackward) return solveTrigEquation(trigBackward[2], trigBackward[3], Number(trigBackward[1]), mathText);

    const tokens = insertImplicitMul(tokenizeMath(normalized));
    const relInfo = splitRelation(tokens);

    if (!relInfo) {
        const tree = parseTokens(tokens);
        addRaw("The expression", mathText);
        const poly = toPoly(tree);
        const hasVar = polyVars(poly).length > 0;
        if (hasVar) {
            addRaw("Simplified", polyToString(poly));
            return "= " + polyToString(poly) + "  (simplified)";
        }
        const n = clean(poly.length ? poly[0].coef : 0);
        const fraction = asFraction(n);
        addRaw("Simplified", String(n) + (fraction ? "  (= " + fraction + ")" : ""));
        return "= " + n + (fraction ? " = " + fraction : "");
    }

    const leftPoly = parseSide(tokens.slice(0, relInfo.idx)), rightPoly = parseSide(tokens.slice(relInfo.idx + 1));
    addRaw(relInfo.rel === "=" ? "The equation" : "The inequality", mathText);
    addRaw("Both sides, simplified", polyToString(leftPoly) + " " + relInfo.rel + " " + polyToString(rightPoly));

    const vars = polyVars(combineTerms(leftPoly.concat(rightPoly)));

    if (relInfo.rel !== "=") return solveInequality(leftPoly, rightPoly, relInfo.rel, vars, instructionText);

    const task = detectTask(instructionText, vars);

    if (task.type === "simplify") {
        const l = leftPoly.length ? leftPoly[0].coef : 0, r = rightPoly.length ? rightPoly[0].coef : 0;
        return clean(l) === clean(r) ? "True: both sides are " + clean(l) + "." : "False: " + clean(l) + " isn't " + clean(r) + ".";
    }
    if (task.type === "ambiguous") {
        return "This has more than one letter (" + task.vars.join(", ") + ") and I'm not sure what you want. "
            + "Try adding a line like \"solve for " + task.vars[0] + "\" or \"find the slope and y-intercept.\"";
    }
    if (task.type === "slope-intercept") return solveSlopeIntercept(leftPoly, rightPoly, vars);
    return solveForVariable(leftPoly, rightPoly, task.variable);
}

function showPieces(event) {
    event.preventDefault();
    const text = document.getElementById("problem").value;
    const error = document.getElementById("error");
    const plain = document.getElementById("plain");
    document.getElementById("steps").replaceChildren();
    error.textContent = "";
    plain.textContent = "";

    try {
        plain.textContent = runSolver(text);
    } catch (problem) {
        error.textContent = problem.message;
    }
}

document.getElementById("solve-form").addEventListener("submit", showPieces);
