// Step solver: type a problem, see every step in PEMDAS order.
// Lessons 1-4 (pieces, × ÷ pass, + − pass, parentheses) written by Derrick 10/24.
// Lessons 5-6 (exponents, pasted symbols, negatives, 2(3+4), solving for x) finished by Mark 10/30.
// Lesson 7 (x², quadratic equations: factoring then the quadratic formula) finished by Mark 12/4.
//
// Every number piece is a value { A, B, C } meaning A·x² + B·x + C. Plain numbers have
// A = 0, B = 0, so the same passes work for "12 + 3*4.5", for "3(x - 2) = x + 4", and for
// "2x^2 - x - 15 = 0". FOIL ((x+3)(x-2)) and squaring a binomial ((x+3)^2) both land here too,
// since (linear) × (linear) and (linear)^2 both come out to degree 2 or less.

function value(A, B, C) {
    return { A: A, B: B, C: C };
}

function isValue(piece) {
    return typeof piece === "object";
}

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

// { A: 2, B: 1, C: -6 } -> "2x² + x - 6", { A: 0, B: 0, C: 5 } -> "5", "*" -> "×"
function show(v) {
    if (!isValue(v)) return { "*": "×", "/": "÷" }[v] ?? v;
    const A = clean(v.A), B = clean(v.B), C = clean(v.C);
    const terms = [];
    if (A !== 0) terms.push((A === 1 ? "" : A === -1 ? "-" : A) + "x²");
    if (B !== 0) terms.push((B === 1 ? "" : B === -1 ? "-" : B) + "x");
    if (terms.length === 0) return String(C);
    let out = terms[0];
    for (let i = 1; i < terms.length; i++) {
        out += terms[i].charAt(0) === "-" ? " - " + terms[i].slice(1) : " + " + terms[i];
    }
    if (C !== 0) out += C < 0 ? " - " + -C : " + " + C;
    return out;
}

// One value inside a step label: 2x + 3 gets ( ) so "2 × (x + 3)" reads right.
function wrap(piece) {
    const nonzero = [piece.A, piece.B, piece.C].filter(function (n) { return clean(n) !== 0; }).length;
    return nonzero > 1 ? "(" + show(piece) + ")" : show(piece);
}

// A value with more than one term gets ( ) so "2 × (x + 3)" reads right,
// and a negative number being powered gets ( ) so (-2) ^ 2 doesn't read as -2 ^ 2.
function showAll(pieces) {
    return pieces.map(function (piece, i) {
        if (!isValue(piece) || pieces.length === 1) return show(piece);
        const insideParens = pieces[i - 1] === "(" && pieces[i + 1] === ")";
        const nonzero = [piece.A, piece.B, piece.C].filter(function (n) { return clean(n) !== 0; }).length;
        const mixed = nonzero > 1;
        const negativeBase = clean(piece.A) === 0 && clean(piece.B) === 0 && piece.C < 0 && pieces[i + 1] === "^";
        return (mixed && !insideParens) || negativeBase ? "(" + show(piece) + ")" : show(piece);
    }).join(" ");
}

// ---------- Lesson 1 (+ Lesson 5 Part B): chop the problem into pieces ----------

function tokenize(text) {
    // Pasted symbols become plain ones: × · → *, ÷ → /, − – → -, ² ³ → ^2 ^3
    const s = text.toLowerCase()
        .replace(/[×·]/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-")
        .replace(/²/g, "^2").replace(/³/g, "^3").replace(/\s+/g, "");
    const pieces = [];
    let i = 0;

    // 2(3), (1)(2) and 3x all mean multiply: add the * nobody typed.
    function pushValueOrOpen(piece) {
        const last = pieces[pieces.length - 1];
        if (last !== undefined && (isValue(last) || last === ")")) pieces.push("*");
        pieces.push(piece);
    }

    function readNumber() {
        let number = "";
        while (i < s.length && "0123456789.".includes(s[i])) {
            number = number + s[i];
            i = i + 1;
        }
        if (number === "." || number.split(".").length > 2) throw new Error("\"" + number + "\" isn't a number.");
        return Number(number);
    }

    while (i < s.length) {
        const ch = s[i];
        const last = pieces[pieces.length - 1];
        const afterOperator = last === undefined || (!isValue(last) && last !== ")");

        if ("0123456789.".includes(ch)) {
            const n = readNumber();
            if (s[i] === "x" && s[i + 1] !== "^") {
                pushValueOrOpen(value(0, n, 0));   // 3x is one piece
                i = i + 1;
            } else {
                pushValueOrOpen(value(0, 0, n));
            }
        } else if (ch === "x") {
            pushValueOrOpen(value(0, 1, 0));
            i = i + 1;
        } else if (ch === "-" && afterOperator) {
            // A negative sign, not subtract: -3, 2 * -3, -(1 + 2), -x
            i = i + 1;
            if (i < s.length && "0123456789.".includes(s[i])) {
                const n = readNumber();
                if (s[i] === "^") {
                    // -2^2 means -(2^2) = -4, so the minus stays outside the power
                    pieces.push(value(0, 0, -1), "*", value(0, 0, n));
                } else if (s[i] === "x" && s[i + 1] !== "^") {
                    pieces.push(value(0, -n, 0));   // -3x is one piece
                    i = i + 1;
                } else {
                    pieces.push(value(0, 0, -n));
                }
            } else if (s[i] === "x" && s[i + 1] !== "^") {
                pieces.push(value(0, -1, 0));   // -x is one piece
                i = i + 1;
            } else {
                pieces.push(value(0, 0, -1), "*");
            }
        } else if (ch === "+" && afterOperator) {
            i = i + 1;   // a plus sign in front of a number changes nothing
        } else if (ch === "(") {
            pushValueOrOpen("(");
            i = i + 1;
        } else if ("+-*/^)=".includes(ch)) {
            pieces.push(ch);
            i = i + 1;
        } else {
            throw new Error("I don't know what \"" + ch + "\" means here. Use numbers, x, + - * / ^ ( ) and =.");
        }
    }
    return pieces;
}

// Catches typos before solving, with a plain reason.
function check(pieces) {
    if (pieces.length === 0) throw new Error("One side is empty. Type something on both sides of the =.");
    let depth = 0;
    pieces.forEach(function (piece, i) {
        if (piece === "(") depth = depth + 1;
        if (piece === ")") {
            depth = depth - 1;
            if (depth < 0) throw new Error("There's a ) without a ( before it.");
            if (pieces[i - 1] === "(") throw new Error("There's an empty ( ).");
        }
        if (!isValue(piece) && "+-*/^".includes(piece)) {
            const before = pieces[i - 1], after = pieces[i + 1];
            if (before === undefined || (!isValue(before) && before !== ")")) throw new Error("\"" + show(piece) + "\" needs a number before it.");
            if (after === undefined || (!isValue(after) && after !== "(")) throw new Error("\"" + show(piece) + "\" needs a number after it.");
        }
    });
    if (depth > 0) throw new Error("A ( never got closed with a ).");
}

// ---------- Lesson 5 + 7: exponents (right to left: 2^3^2 = 2^9 = 512; x^2 and (x+b)^2 too) ----------

function exponents(pieces, start) {
    let end = start;
    while (end < pieces.length && pieces[end] !== ")") end = end + 1;
    let i = pieces.lastIndexOf("^", end - 1);
    while (i >= start) {
        const left = pieces[i - 1];
        const right = pieces[i + 1];
        if (clean(right.A) !== 0 || clean(right.B) !== 0) throw new Error("x can't be up in the exponent here.");
        const power = clean(right.C);
        let answer;
        if (clean(left.A) !== 0) {
            if (power !== 1) throw new Error("This solver handles up to x² (quadratics), not higher powers of x.");
            answer = left;
        } else if (clean(left.B) !== 0) {
            if (power === 1) {
                answer = left;
            } else if (power === 2) {
                // (Bx + C)^2 = B²x² + 2BC·x + C²
                answer = value(left.B * left.B, 2 * left.B * left.C, left.C * left.C);
            } else {
                throw new Error("This solver handles up to x² (quadratics), not higher powers of x.");
            }
        } else {
            answer = value(0, 0, Math.pow(left.C, power));
            if (!isFinite(answer.C)) throw new Error(show(left) + " ^ " + show(right) + " isn't a real number.");
        }
        pieces.splice(i - 1, 3, answer);
        const leftText = clean(left.A) === 0 && clean(left.B) === 0 && left.C < 0 ? "(" + show(left) + ")" : wrap(left);
        addStep(leftText + " ^ " + show(right) + " = " + show(answer), pieces);
        end = end - 2;
        i = pieces.lastIndexOf("^", end - 1);
    }
}

// ---------- Lesson 2 + 7: multiply / divide, left to right (FOIL included, up to x²) ----------

// A value as [C, B, A] (power = array spot), so two can be multiplied like polynomials.
function polyOf(v) {
    return [v.C, v.B, v.A];
}

function fromPoly(poly) {
    return value(poly[2] || 0, poly[1] || 0, poly[0] || 0);
}

function polyMul(p, q) {
    const out = new Array(p.length + q.length - 1).fill(0);
    p.forEach(function (x, i) { q.forEach(function (y, j) { out[i + j] += x * y; }); });
    return out;
}

function multiplyDivide(pieces, start) {
    let i = start;
    while (i < pieces.length && pieces[i] !== ")") {
        const op = pieces[i];
        if (op === "*" || op === "/") {
            const left = pieces[i - 1];
            const right = pieces[i + 1];
            let answer;
            if (op === "*") {
                const product = polyMul(polyOf(left), polyOf(right));
                for (let power = 3; power < product.length; power++) {
                    if (clean(product[power]) !== 0) throw new Error("That multiplies out past x². This solver handles up to x² (quadratics).");
                }
                answer = fromPoly(product);
            } else {
                if (clean(right.A) !== 0 || clean(right.B) !== 0) throw new Error("Dividing by x (or x²) isn't something this solver does.");
                if (clean(right.C) === 0) throw new Error("Can't divide by 0: " + show(left) + " ÷ 0 has no answer.");
                answer = value(left.A / right.C, left.B / right.C, left.C / right.C);
            }
            pieces.splice(i - 1, 3, answer);
            addStep(wrap(left) + " " + show(op) + " " + wrap(right) + " = " + show(answer), pieces);
        } else {
            i = i + 1;
        }
    }
}

// ---------- Lesson 3: add / subtract, left to right ----------

function addSubtract(pieces, start) {
    let i = start;
    while (i < pieces.length && pieces[i] !== ")") {
        const op = pieces[i];
        if (op === "+" || op === "-") {
            const left = pieces[i - 1];
            const right = pieces[i + 1];
            const sign = op === "+" ? 1 : -1;
            const answer = value(left.A + sign * right.A, left.B + sign * right.B, left.C + sign * right.C);
            pieces.splice(i - 1, 3, answer);
            // Same-degree terms actually combined? 2x + 3 has nothing to combine
            // (no shared degree is nonzero on both sides), so it isn't a step.
            const combined = (clean(left.A) !== 0 && clean(right.A) !== 0)
                || (clean(left.B) !== 0 && clean(right.B) !== 0)
                || (clean(left.C) !== 0 && clean(right.C) !== 0);
            if (combined) addStep(wrap(left) + " " + op + " " + wrap(right) + " = " + show(answer), pieces);
        } else {
            i = i + 1;
        }
    }
}

// ---------- Lesson 4: parentheses, innermost first ----------

function parentheses(pieces) {
    let close = pieces.indexOf(")");
    while (close !== -1) {
        const open = pieces.lastIndexOf("(", close);
        exponents(pieces, open + 1);
        multiplyDivide(pieces, open + 1);
        addSubtract(pieces, open + 1);
        pieces.splice(open, 3, pieces[open + 1]);
        addStep("Drop the ( )", pieces);
        close = pieces.indexOf(")");
    }
}

// One whole side, in PEMDAS order. Returns its single value.
function simplify(pieces) {
    parentheses(pieces);
    exponents(pieces, 0);
    multiplyDivide(pieces, 0);
    addSubtract(pieces, 0);
    return pieces[0];
}

// ---------- Lesson 7: quadratic equations (Ax² + Bx + C = 0, A != 0) ----------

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

// Every whole-number pair that multiplies to n (n != 0), both signs: 6 -> [1,6],[-1,-6],[2,3],[-2,-3]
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

// p·x + q as "(2x + 5)" or "(x - 3)"
function factorText(p, q) {
    return "(" + show(value(0, p, q)) + ")";
}

// x = <number>, plus "(= fraction)" when it isn't whole.
function rootText(x) {
    x = clean(x);
    const fraction = asFraction(x);
    return "x = " + x + (fraction ? "  (= " + fraction + ")" : "");
}

function solveQuadraticZero(A, B, C) {
    const whole = Number.isInteger(A) && Number.isInteger(B) && Number.isInteger(C);
    if (whole) {
        let gcf = gcdPair(gcdPair(A, B), C) || 1;
        if (A < 0) gcf = -gcf;
        const a2 = A / gcf, b2 = B / gcf, c2 = C / gcf;
        const front = gcf === 1 ? "" : gcf === -1 ? "-" : String(gcf);

        if (c2 === 0) {
            // gcf·x·(a2·x + b2) = 0
            addRaw("Factor out x", front + "x" + factorText(a2, b2) + " = 0");
            const x2 = clean(-b2 / a2);
            addRaw("Set x = 0", "x = 0");
            addRaw("Set " + factorText(a2, b2) + " = 0", rootText(x2));
            return x2 === 0 ? "One answer: x = 0." : "x = 0  or  " + rootText(x2);
        }

        const pair = factorPairsOf(a2 * c2).find(function (pr) { return pr[0] + pr[1] === b2; });
        if (pair) {
            const m = pair[0], n = pair[1];
            const g1 = gcdPair(a2, m);
            const p = a2 / g1, q = m / g1, k = n / p;
            addRaw("Factor it (AC method)", front + factorText(p, q) + factorText(g1, k) + " = 0");
            const x1 = clean(-q / p), x2 = clean(-k / g1);
            addRaw("Set " + factorText(p, q) + " = 0", rootText(x1));
            addRaw("Set " + factorText(g1, k) + " = 0", rootText(x2));
            return x1 === x2 ? "One answer: " + rootText(x1) + "." : rootText(x1) + "  or  " + rootText(x2);
        }
        addRaw("Try to factor", "No whole-number pair works");
    }

    // Fall back: the quadratic formula.
    const disc = clean(B * B - 4 * A * C);
    addRaw("Discriminant: b² - 4ac", clean(B) + "² - 4(" + clean(A) + ")(" + clean(C) + ") = " + disc);
    if (disc < 0) {
        addRaw("Negative discriminant", "No real solutions");
        return "No real solutions (the discriminant is negative).";
    }
    const root = Math.sqrt(disc);
    const rootIsWhole = Number.isInteger(root);
    const rootShown = rootIsWhole ? String(root) : "√" + disc;
    addRaw("x = (-b ± √discriminant) / 2a", "x = (" + -clean(B) + " ± " + rootShown + ") / " + clean(2 * A));
    const x1 = clean((-B + root) / (2 * A)), x2 = clean((-B - root) / (2 * A));
    if (disc === 0) {
        addRaw("Answer", rootText(x1));
        return "One answer: " + rootText(x1) + ".";
    }
    addRaw("Do + and - separately" + (rootIsWhole ? "" : " (as decimals)"), rootText(x1) + "  or  " + rootText(x2));
    const exactText = rootIsWhole ? "" : "  (exact: x = (" + -clean(B) + " ± √" + disc + ") / " + clean(2 * A) + ")";
    return rootText(x1) + "  or  " + rootText(x2) + exactText;
}

function solveEquation(left, right) {
    addRaw("Both sides simplified", show(left) + " = " + show(right));

    const A = clean(left.A - right.A);
    if (A !== 0) {
        const B = clean(left.B - right.B), C = clean(left.C - right.C);
        const rightIsZero = clean(right.A) === 0 && clean(right.B) === 0 && clean(right.C) === 0;
        if (!rightIsZero) addRaw("Move everything to one side (subtract the right side)", show(value(A, B, C)) + " = 0");
        return solveQuadraticZero(A, B, C);
    }

    // ---- Linear: a·x = b, same moves as before ----
    const a = clean(left.B - right.B);
    const b = clean(right.C - left.C);
    if (clean(right.B) !== 0) {
        addRaw((right.B < 0 ? "Add " + show(value(0, -right.B, 0)) + " to" : "Subtract " + show(value(0, right.B, 0)) + " from") + " both sides",
            show(value(0, a, left.C)) + " = " + show(value(0, 0, right.C)));
    }
    if (clean(left.C) !== 0) {
        addRaw((left.C < 0 ? "Add " + clean(-left.C) + " to" : "Subtract " + clean(left.C) + " from") + " both sides",
            show(value(0, a, 0)) + " = " + clean(b));
    }
    if (clean(a) === 0) {
        addRaw("The x's cancelled", "0 = " + clean(b));
        return clean(b) === 0 ? "True for every x: any number works." : "That's false, so there's no solution.";
    }
    const x = b / a;
    if (clean(a) !== 1) addRaw("Divide both sides by " + clean(a), "x = " + clean(b) + " ÷ " + clean(a));
    const fraction = asFraction(clean(x));
    addRaw("Answer", "x = " + clean(x) + (fraction ? "  (= " + fraction + ")" : ""));
    return "x = " + clean(x) + (fraction ? " = " + fraction : "") + ". Check: both sides come out to " + clean(left.B * x + left.C) + ".";
}

// ---------- Showing the steps ----------

let sideLabel = "";   // "(left side)" / "(right side)" while solving an equation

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

function addStep(label, pieces) {
    addRaw(label + (sideLabel ? "  " + sideLabel : ""), showAll(pieces));
}

function showPieces(event) {
    event.preventDefault();
    const text = document.getElementById("problem").value;
    const error = document.getElementById("error");
    const plain = document.getElementById("plain");
    document.getElementById("steps").replaceChildren();
    error.textContent = "";
    plain.textContent = "";
    sideLabel = "";

    try {
        const pieces = tokenize(text);
        const equals = pieces.filter(function (piece) { return piece === "="; }).length;
        if (equals > 1) throw new Error("Only one = please.");
        if (equals === 0) {
            check(pieces);
            addStep("The pieces", pieces);
            const answer = simplify(pieces);
            const hasX = clean(answer.A) !== 0 || clean(answer.B) !== 0;
            const fraction = hasX ? null : asFraction(clean(answer.C));
            plain.textContent = "= " + show(answer) + (fraction ? " = " + fraction : "") + (hasX ? "  (simplified)" : "");
            return;
        }
        const at = pieces.indexOf("=");
        const left = pieces.slice(0, at), right = pieces.slice(at + 1);
        check(left);
        check(right);
        addRaw("The pieces", showAll(left) + " = " + showAll(right));
        const hasX = pieces.some(function (piece) { return isValue(piece) && (piece.A !== 0 || piece.B !== 0); });
        sideLabel = "(left side)";
        const l = simplify(left);
        sideLabel = "(right side)";
        const r = simplify(right);
        sideLabel = "";
        if (!hasX) {
            plain.textContent = clean(l.C) === clean(r.C) ? "True: both sides are " + show(l) + "." : "False: " + show(l) + " isn't " + show(r) + ".";
            return;
        }
        plain.textContent = solveEquation(l, r);
    } catch (problem) {
        error.textContent = problem.message;
    }
}

document.getElementById("solve-form").addEventListener("submit", showPieces);
