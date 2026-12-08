// What a new password needs, for creating an account and for choosing a new password.

const RULES: [RegExp, string][] = [
    [/.{8,}/, 'Password must be at least 8 characters'],
    [/[A-Z]/, 'Must contain an uppercase letter'],
    [/[0-9]/, 'Must contain a number'],
    [/[^A-Za-z0-9]/, 'Must contain a special character'],
]

/** The first thing a new password is missing, or null if it's fine. */
export function passwordProblem(password: string): string | null {
    return RULES.find(([rule]) => !rule.test(password))?.[1] ?? null
}

/** 0 to 4: how many of the rules it meets. */
export function passwordStrength(password: string): number {
    return RULES.filter(([rule]) => rule.test(password)).length
}
