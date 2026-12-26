/** A figure that counts up: every number inside the text grows from zero together. */
export class Counting {
  static at(final: string, share: number): string {
    if (share >= 1) return final
    return final.replace(/\d[\d,]*(?:\.\d+)?/g, (found) => {
      const places = found.split('.')[1]?.length ?? 0
      const value = Number(found.replaceAll(',', '')) * share
      const text = found.includes(',') ? value.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places }) : value.toFixed(places)
      return text
    })
  }
}
