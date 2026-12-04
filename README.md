# MathSteps

A "show your work" math cheat sheet for College Algebra. Pick a formula, read it in plain English, type your numbers, and see every step.

- **45 formulas and conversions:** slope, line equations, distance, midpoint, linear and quadratic equations, order of operations, exponents and roots, percents, area/perimeter/volume, and conversions (temperature, length, weight, volume, area, time, speed, fractions/decimals/percents, scientific notation, degrees/radians).
- **Polynomials and equations (`algebra.js`):** adding/subtracting and multiplying polynomials, special products, the factoring plan, factoring trinomials (guess-and-check and the ac-method), difference of squares, sum/difference of cubes, synthetic division, linear equations with x on both sides, quadratics by factoring and by completing the square, absolute value equations, and linear inequalities.
- **Step solver (`solver.html`):** paste the whole problem, instruction sentence and all, like `Find the slope and y-intercept of the line. 6x - 9y = 54`, `(x+3)(x-2)`, `2x^2 - x - 15 = 0`, `x^3 - 6x^2 + 11x - 6 = 0`, `3x - 4 < 11`, `2x + y = 5 and x - y = 1`, `x + y + z = 6 and x - y + z = 2 and x + y - z = 0`, `sin(2x+1) = 0.5`, or `Solve for y. xy + 2 = 10`. It parses into an expression tree (any variable letters, not just x), reads the instruction sentence to pick the task (solve for a variable, slope/y-intercept, or just simplify), and shows every step:
  - Parentheses/FOIL, combining like terms, isolating a variable (its coefficient can itself be an expression in another letter, shown as a fraction, like `xy = 20` solving to `x = 20 / y`)
  - Quadratics by factoring (AC method) with the quadratic formula as a fallback
  - Cubics, quartics, and beyond by the rational root theorem, falling back to a numerical root search (clearly labeled as an approximation) when no rational root exists — there's no general algebraic formula for degree 5+ (Abel-Ruffini theorem), so this is as exact as it can get
  - Linear inequalities, any number of variables, with the sign flip on a negative divide explained and interval notation when it resolves to a single number
  - A linear system of N equations in N unknowns (elimination for 2, Gauss-Jordan for 3+), with contradiction/dependent-equation detection
  - Trig equations `sin/cos/tan(expr) = k`, where expr is linear in one variable (so `sin(2x+1) = k` works, not just `sin(x) = k`): principal value plus the general solution, period scaled correctly
- **Genuine math limits, not missing code** (clean, explained errors): a squared variable multiplied by another letter (needs a symbolic square root that doesn't always exist), dividing an inequality by an expression whose sign isn't known (the flip is genuinely undecided), and a system where the equation count doesn't match the letter count (no parametric/underdetermined solving).
- Plain HTML, CSS and JavaScript. No build step: open `index.html`.

Adding a formula = one new entry in `formulas.js` (or `algebra.js` for polynomial/equation pages).
