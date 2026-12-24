/** `lab run` sets TRACEMILL_LAB; a session inside a lab run is not the user's own work, as in hooks/register.tsx */
export class AgyLabEnv {
  static inside(value: string | undefined = process.env.TRACEMILL_LAB): boolean {
    return value === 'none' || /\/rules-[\w-]+\.json$/.test(value ?? '')
  }
}
