# MathSteps

A "show your work" math cheat sheet for College Algebra. Pick a formula, read it in plain English, type your numbers, and see every step.

- **45 formulas and conversions:** slope, line equations, distance, midpoint, linear and quadratic equations, order of operations, exponents and roots, percents, area/perimeter/volume, and conversions (temperature, length, weight, volume, area, time, speed, fractions/decimals/percents, scientific notation, degrees/radians).
- **Polynomials and equations (`algebra.js`):** adding/subtracting and multiplying polynomials, special products, the factoring plan, factoring trinomials (guess-and-check and the ac-method), difference of squares, sum/difference of cubes, synthetic division, linear equations with x on both sides, quadratics by factoring and by completing the square, absolute value equations, and linear inequalities.
- **Step solver (`solver.html`):** paste the whole problem, instruction sentence and all, like `Find the slope and y-intercept of the line. 6x - 9y = 54`, `(x+3)(x-2)`, `2x^2 - x - 15 = 0`, `x^3 - 6x^2 + 11x - 6 = 0`, `3x - 4 < 11`, `2x + y = 5 and x - y = 1`, or `sin(x) = 0.5`. It parses into an expression tree (any variable letters, not just x), reads the instruction sentence to pick the task (solve for a variable, slope/y-intercept, or just simplify), and shows every step: parentheses/FOIL, combining like terms, isolating the variable, quadratics by factoring with the quadratic formula as a fallback, cubics/quartics by the rational root theorem, linear inequalities (with the sign flip explained), a system of 2 linear equations by elimination, and basic trig equations (principal value plus the general solution).
- **Still out of scope for the step solver** (clean errors, not silent wrong answers): systems of 3+ equations, trig equations with a compound argument like sin(2x+1), a cubic/quartic with no rational root, a term where two variables multiply together (xy), and inequalities with more than one variable.
- Plain HTML, CSS and JavaScript. No build step: open `index.html`.

Adding a formula = one new entry in `formulas.js` (or `algebra.js` for polynomial/equation pages).
