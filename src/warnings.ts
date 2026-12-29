const LOW_VOLTS = 12;
const LOW_FUEL_PERCENT = 15;

export function warnings(voltage: number | undefined, fuelPercent: number | undefined): string[] {
  const out: string[] = [];
  if (voltage !== undefined && voltage < LOW_VOLTS) out.push(`აკუმულატორი სუსტია: ${voltage.toFixed(1)} V. შეამოწმეთ, სანამ მანქანა აღარ დაიქოქება.`);
  if (fuelPercent !== undefined && fuelPercent <= LOW_FUEL_PERCENT) out.push(`საწვავი ცოტაა: ${fuelPercent.toFixed(0)}%.`);
  return out;
}
