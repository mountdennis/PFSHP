export interface NeedleSpec {
  gauge: string;
  innerDiameterMm: number;
}

export const NEEDLE_GAUGES: NeedleSpec[] = [
  { gauge: "18G", innerDiameterMm: 0.838 },
  { gauge: "19G", innerDiameterMm: 0.686 },
  { gauge: "20G", innerDiameterMm: 0.603 },
  { gauge: "21G", innerDiameterMm: 0.514 },
  { gauge: "22G", innerDiameterMm: 0.413 },
  { gauge: "23G", innerDiameterMm: 0.337 },
  { gauge: "24G", innerDiameterMm: 0.311 },
  { gauge: "25G", innerDiameterMm: 0.260 },
  { gauge: "26G", innerDiameterMm: 0.260 },
  { gauge: "27G", innerDiameterMm: 0.210 },
  { gauge: "28G", innerDiameterMm: 0.184 },
  { gauge: "29G", innerDiameterMm: 0.184 },
  { gauge: "30G", innerDiameterMm: 0.159 },
  { gauge: "31G", innerDiameterMm: 0.133 },
  { gauge: "32G", innerDiameterMm: 0.108 },
  { gauge: "33G", innerDiameterMm: 0.089 },
  { gauge: "34G", innerDiameterMm: 0.082 },
];

export const SYRINGE_SIZES = [
  { label: "0.5 mL (4.65 mm ID)", idMm: 4.65 },
  { label: "1 mL Long (6.35 mm ID)", idMm: 6.35 },
  { label: "1 mL Standard (6.35 mm ID)", idMm: 6.35 },
  { label: "2.25 mL (8.65 mm ID)", idMm: 8.65 },
  { label: "3 mL (9.50 mm ID)", idMm: 9.50 },
  { label: "5 mL (11.90 mm ID)", idMm: 11.90 },
  { label: "10 mL (14.50 mm ID)", idMm: 14.50 },
];
