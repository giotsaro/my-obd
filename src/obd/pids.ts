export type Pid = {
  pid: number;
  bytes: number;
  label: string;
  unit: string;
  digits: number;
  decode: (b: number[]) => number;
};

export const COOLANT_PID = 0x05;
export const RPM_PID = 0x0c;
export const SPEED_PID = 0x0d;
export const FUEL_LEVEL_PID = 0x2f;
/** The car's total mileage. Mostly cars from about 2019 on give it. */
export const ODOMETER_PID = 0xa6;

const percent = (b: number[]) => (b[0] * 100) / 255;
const temp = (b: number[]) => b[0] - 40;

export const PIDS: Pid[] = [
  { pid: RPM_PID, bytes: 2, label: 'ძრავის ბრუნი', unit: 'ბრ/წთ', digits: 0, decode: (b) => (b[0] * 256 + b[1]) / 4 },
  { pid: SPEED_PID, bytes: 1, label: 'სიჩქარე', unit: 'კმ/სთ', digits: 0, decode: (b) => b[0] },
  { pid: COOLANT_PID, bytes: 1, label: 'გამაგრილებელი', unit: '°C', digits: 0, decode: temp },
  { pid: 0x04, bytes: 1, label: 'ძრავის დატვირთვა', unit: '%', digits: 0, decode: percent },
  { pid: 0x11, bytes: 1, label: 'დროსელი', unit: '%', digits: 0, decode: percent },
  { pid: FUEL_LEVEL_PID, bytes: 1, label: 'საწვავი ავზში', unit: '%', digits: 0, decode: percent },
  { pid: 0x5b, bytes: 1, label: 'ჰიბრიდის ბატარეა', unit: '%', digits: 0, decode: percent },
  { pid: 0x42, bytes: 2, label: 'ბლოკის ძაბვა', unit: 'V', digits: 1, decode: (b) => (b[0] * 256 + b[1]) / 1000 },
  { pid: 0x0f, bytes: 1, label: 'შემშვები ჰაერი', unit: '°C', digits: 0, decode: temp },
  { pid: 0x5c, bytes: 1, label: 'ძრავის ზეთი', unit: '°C', digits: 0, decode: temp },
  { pid: 0x46, bytes: 1, label: 'გარე ტემპერატურა', unit: '°C', digits: 0, decode: temp },
  { pid: ODOMETER_PID, bytes: 4, label: 'გარბენი', unit: 'კმ', digits: 0, decode: (b) => (b[0] * 2 ** 24 + b[1] * 2 ** 16 + b[2] * 256 + b[3]) / 10 },
];
