/** The tax year of the returns people file this year, such as "2026" during 2027. */
export const lastTaxYear = () => String(new Date().getFullYear() - 1);
