/** What the terminal may send: questions only, whatever the person types. */

/**
 * Adapter commands that ask or change how it shows answers, until it is switched off. Everything else stays out: some
 * write to the adapter's memory (PP, SP), and with formatting off (CAF0) the bytes of a harmless question can clear codes.
 */
const ADAPTER = /^(ATI|ATZ|ATWS|ATD|AT@1|AT@2|ATRV|ATDP|ATDPN|ATIGN|ATCS|AT[ELSH][01]|ATAL|ATAT[012]|ATST[0-9A-F]{2}|ATTPA?[0-9A]|STI|STDI)$/;
/**
 * Services that only read: values (01), a freeze frame (02), codes (03, 07, 0A), test results (05, 06),
 * the car's identity (09) and a maker's own values (22). The last digit may be the number of answers to wait for.
 */
const CAR = /^((01|05|06|09)([0-9A-F]{2}){1,6}|02([0-9A-F]{2}){1,2}|22([0-9A-F]{4}){1,3}|03|07|0A)[0-9A-F]?$/;

/** The command as it will be sent; undefined if it might change something. */
export function readOnly(typed: string): string | undefined {
  const cmd = typed.toUpperCase().replace(/ /g, '');
  return ADAPTER.test(cmd) || CAR.test(cmd) ? cmd : undefined;
}

/** Makes every byte visible: line ends as new lines, other unprintable ones as <1F>. */
export const visible = (text: string) =>
  text
    .replace(/[^\x20-\x7e\r\n]/g, (c) => `<${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}>`)
    .replace(/[\r\n]+/g, '\n');
