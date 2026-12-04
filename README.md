# MathSteps

A "show your work" math cheat sheet for College Algebra. Pick a formula, read it in plain English, type your numbers, and see every step.

- **45 formulas and conversions:** slope, line equations, distance, midpoint, linear and quadratic equations, order of operations, exponents and roots, percents, area/perimeter/volume, and conversions (temperature, length, weight, volume, area, time, speed, fractions/decimals/percents, scientific notation, degrees/radians).
- **Polynomials and equations (`algebra.js`):** adding/subtracting and multiplying polynomials, special products, the factoring plan, factoring trinomials (guess-and-check and the ac-method), difference of squares, sum/difference of cubes, synthetic division, linear equations with x on both sides, quadratics by factoring and by completing the square, absolute value equations, and linear inequalities.
- **Step solver (`solver.html`):** paste the whole problem, instruction sentence and all, like `Find the slope and y-intercept of the line. 6x - 9y = 54`, `(x+3)(x-2)`, `2x^2 - x - 15 = 0`, `3x - 4 < 11`, or `2x + y = 5 and x - y = 1`. It parses into an expression tree (any variable letters, not just x), reads the instruction sentence to pick the task (solve for a variable, slope/y-intercept, or just simplify), and shows every step: parentheses/FOIL, combining like terms, isolating the variable, quadratics by factoring with the quadratic formula as a fallback, linear inequalities (with the sign flip explained), and a system of 2 linear equations by elimination.
- Plain HTML, CSS and JavaScript. No build step: open `index.html`.

Adding a formula = one new entry in `formulas.js` (or `algebra.js` for polynomial/equation pages).
