/**
 * Browser-to-cloud latency: every public region of Azure, AWS, Google Cloud,
 * Alibaba Cloud and Tencent Cloud. Each probe is a no-cors request to a
 * regional endpoint; the first request pays for DNS, TCP and TLS, so it is
 * discarded and the fastest of the following samples is reported.
 */

export type CloudId = 'aws' | 'azure' | 'gcp' | 'aliyun' | 'tencent';

export type CloudRegion = { cloud: CloudId; id: string; name: string; location: string; url: string };

export const CLOUDS: { id: CloudId; name: string; note?: string }[] = [
  { id: 'aws', name: 'AWS' },
  { id: 'azure', name: 'Azure' },
  { id: 'gcp', name: 'Google Cloud', note: 'Google terminates connections at its nearest edge, so GCP figures can read lower than the true distance to the region.' },
  { id: 'aliyun', name: 'Alibaba Cloud' },
  { id: 'tencent', name: 'Tencent Cloud' },
];

const AWS: [string, string][] = [
  ['us-east-1', 'N. Virginia'],
  ['us-east-2', 'Ohio'],
  ['us-west-1', 'N. California'],
  ['us-west-2', 'Oregon'],
  ['ca-central-1', 'Montreal'],
  ['ca-west-1', 'Calgary'],
  ['mx-central-1', 'Mexico'],
  ['sa-east-1', 'São Paulo'],
  ['eu-west-1', 'Ireland'],
  ['eu-west-2', 'London'],
  ['eu-west-3', 'Paris'],
  ['eu-central-1', 'Frankfurt'],
  ['eu-central-2', 'Zurich'],
  ['eu-south-1', 'Milan'],
  ['eu-south-2', 'Spain'],
  ['eu-north-1', 'Stockholm'],
  ['il-central-1', 'Tel Aviv'],
  ['me-south-1', 'Bahrain'],
  ['me-central-1', 'UAE'],
  ['af-south-1', 'Cape Town'],
  ['ap-east-1', 'Hong Kong'],
  ['ap-east-2', 'Taipei'],
  ['ap-south-1', 'Mumbai'],
  ['ap-south-2', 'Hyderabad'],
  ['ap-northeast-1', 'Tokyo'],
  ['ap-northeast-2', 'Seoul'],
  ['ap-northeast-3', 'Osaka'],
  ['ap-southeast-1', 'Singapore'],
  ['ap-southeast-2', 'Sydney'],
  ['ap-southeast-3', 'Jakarta'],
  ['ap-southeast-4', 'Melbourne'],
  ['ap-southeast-5', 'Malaysia'],
  ['ap-southeast-6', 'New Zealand'],
  ['ap-southeast-7', 'Thailand'],
  ['cn-north-1', 'Beijing'],
  ['cn-northwest-1', 'Ningxia'],
];

// Purpose-built per-region static sites (the same ones azurespeed.com measures).
const AZURE: [string, string, string][] = [
  ['Israel Central', 'Israel', 'https://speedtestmeic18632.z39.web.core.windows.net'],
  ['West Europe', 'Netherlands', 'https://speedtestwe07148.z6.web.core.windows.net'],
  ['Southeast Asia', 'Singapore', 'https://speedtestsea18632.z23.web.core.windows.net'],
  ['East Asia', 'Hong Kong SAR', 'https://stea09073.z7.web.core.windows.net'],
  ['North Central US', 'Illinois', 'https://speedtestnsus18632.z14.web.core.windows.net'],
  ['North Europe', 'Ireland', 'https://speedtestne18632.z16.web.core.windows.net'],
  ['South Central US', 'Texas', 'https://speedtestscus18632.z21.web.core.windows.net'],
  ['West US', 'California', 'https://stwus09377.z22.web.core.windows.net'],
  ['East US', 'Virginia', 'https://steus09377.z13.web.core.windows.net'],
  ['Japan East', 'Tokyo, Saitama', 'https://stjpe09377.z11.web.core.windows.net'],
  ['Japan West', 'Osaka', 'https://speedtestjpw18632.z31.web.core.windows.net'],
  ['Central US', 'Iowa', 'https://stcus09377.z19.web.core.windows.net'],
  ['East US 2', 'Virginia', 'https://steus208516.z20.web.core.windows.net'],
  ['Australia Southeast', 'Victoria', 'https://speedtestozse07105.z26.web.core.windows.net'],
  ['Australia East', 'New South Wales', 'https://speedtestoze18632.z8.web.core.windows.net'],
  ['UK West', 'Cardiff', 'https://stukw08516.z35.web.core.windows.net'],
  ['UK South', 'London', 'https://speedtestuks18632.z33.web.core.windows.net'],
  ['Canada Central', 'Toronto', 'https://speedtestcac18632.z9.web.core.windows.net'],
  ['Canada East', 'Quebec', 'https://speedtestcae18632.z27.web.core.windows.net'],
  ['West US 2', 'Washington', 'https://speedtestwestus218632.z5.web.core.windows.net'],
  ['West India', 'Mumbai', 'https://speedtestwestindia18632.z10.web.core.windows.net'],
  ['South India', 'Chennai', 'https://stei08516.z30.web.core.windows.net'],
  ['Central India', 'Pune', 'https://stci08318.z29.web.core.windows.net'],
  ['Korea Central', 'Seoul', 'https://stkc09377.z12.web.core.windows.net'],
  ['Korea South', 'Busan', 'https://speedtestkoreasout18632.z32.web.core.windows.net'],
  ['West Central US', 'Wyoming', 'https://speedtestwestcentr18632.z4.web.core.windows.net'],
  ['France Central', 'Paris', 'https://speedtestfrc18632.z28.web.core.windows.net'],
  ['South Africa North', 'Johannesburg', 'https://speedtestsan18632.z1.web.core.windows.net'],
  ['UAE North', 'Dubai', 'https://speedtestuaen18632.z1.web.core.windows.net'],
  ['Germany West Central', 'Frankfurt', 'https://speedtestden18632.z1.web.core.windows.net'],
  ['Norway East', 'Norway', 'https://speedtestene18632.z1.web.core.windows.net'],
  ['Brazil South', 'Sao Paulo State', 'https://speedtestnea18632.z15.web.core.windows.net'],
  ['Sweden Central', 'Gävle', 'https://speedtestesc218632.z1.web.core.windows.net'],
  ['West US 3', 'Phoenix', 'https://speedtestwus318632.z1.web.core.windows.net'],
  ['Qatar Central', 'Doha', 'https://speedtestaqc18632.z1.web.core.windows.net'],
  ['Poland Central', 'Warsaw', 'https://speedtestplc18632.z36.web.core.windows.net'],
  ['Italy North', 'Milan', 'https://speedtestein18632.z38.web.core.windows.net'],
  ['Mexico Central', 'Querétaro State', 'https://speedtestmmc18632.z41.web.core.windows.net'],
  ['Australia Central', 'Canberra', 'https://speedtestapac18632.z24.web.core.windows.net'],
  ['Jio India West', 'Jamnagar', 'https://jioindiawest47365.z1.web.core.windows.net'],
  ['Switzerland North', 'Zurich', 'https://speedtestesn18632.z1.web.core.windows.net'],
  ['New Zealand North', 'Auckland', 'https://speedtestnzn18632.z44.web.core.windows.net'],
  ['Malaysia West', 'Kuala Lumpur', 'https://speedtestamw18632.z48.web.core.windows.net'],
  ['Indonesia Central', 'Jakarta', 'https://speedtestaic18632.z45.web.core.windows.net'],
  ['Chile Central', 'Santiago', 'https://speedtestchile53201.z47.web.core.windows.net'],
  ['Spain Central', 'Madrid', 'https://speedtestspain53288.z43.web.core.windows.net'],
  ['Austria East', 'Vienna', 'https://speedtestat53726.z49.web.core.windows.net'],
  ['Denmark East', 'Copenhagen', 'https://speedtestdke97182.blob.core.windows.net/speedtest/cb.json'],
];

const GCP: [string, string][] = [
  ['us-central1', 'Iowa'],
  ['us-east1', 'South Carolina'],
  ['us-east4', 'N. Virginia'],
  ['us-east5', 'Columbus'],
  ['us-south1', 'Dallas'],
  ['us-west1', 'Oregon'],
  ['us-west2', 'Los Angeles'],
  ['us-west3', 'Salt Lake City'],
  ['us-west4', 'Las Vegas'],
  ['northamerica-northeast1', 'Montréal'],
  ['northamerica-northeast2', 'Toronto'],
  ['northamerica-south1', 'Querétaro'],
  ['southamerica-east1', 'São Paulo'],
  ['southamerica-west1', 'Santiago'],
  ['europe-west1', 'Belgium'],
  ['europe-west2', 'London'],
  ['europe-west3', 'Frankfurt'],
  ['europe-west4', 'Netherlands'],
  ['europe-west6', 'Zurich'],
  ['europe-west8', 'Milan'],
  ['europe-west9', 'Paris'],
  ['europe-west10', 'Berlin'],
  ['europe-west12', 'Turin'],
  ['europe-central2', 'Warsaw'],
  ['europe-north1', 'Finland'],
  ['europe-north2', 'Stockholm'],
  ['europe-southwest1', 'Madrid'],
  ['me-central1', 'Doha'],
  ['me-central2', 'Dammam'],
  ['me-west1', 'Tel Aviv'],
  ['africa-south1', 'Johannesburg'],
  ['asia-east1', 'Taiwan'],
  ['asia-east2', 'Hong Kong'],
  ['asia-northeast1', 'Tokyo'],
  ['asia-northeast2', 'Osaka'],
  ['asia-northeast3', 'Seoul'],
  ['asia-south1', 'Mumbai'],
  ['asia-south2', 'Delhi'],
  ['asia-southeast1', 'Singapore'],
  ['asia-southeast2', 'Jakarta'],
  ['australia-southeast1', 'Sydney'],
  ['australia-southeast2', 'Melbourne'],
];

const ALIYUN: [string, string][] = [
  ['cn-hangzhou', 'Hangzhou'],
  ['cn-shanghai', 'Shanghai'],
  ['cn-qingdao', 'Qingdao'],
  ['cn-beijing', 'Beijing'],
  ['cn-zhangjiakou', 'Zhangjiakou'],
  ['cn-huhehaote', 'Hohhot'],
  ['cn-wulanchabu', 'Ulanqab'],
  ['cn-shenzhen', 'Shenzhen'],
  ['cn-heyuan', 'Heyuan'],
  ['cn-guangzhou', 'Guangzhou'],
  ['cn-chengdu', 'Chengdu'],
  ['cn-hongkong', 'Hong Kong'],
  ['ap-northeast-1', 'Tokyo'],
  ['ap-northeast-2', 'Seoul'],
  ['ap-southeast-1', 'Singapore'],
  ['ap-southeast-3', 'Kuala Lumpur'],
  ['ap-southeast-5', 'Jakarta'],
  ['ap-southeast-6', 'Manila'],
  ['ap-southeast-7', 'Bangkok'],
  ['us-west-1', 'Silicon Valley'],
  ['us-east-1', 'Virginia'],
  ['na-south-1', 'Mexico'],
  ['sa-east-1', 'São Paulo'],
  ['eu-central-1', 'Frankfurt'],
  ['eu-west-1', 'London'],
  ['me-east-1', 'Dubai'],
  ['me-central-1', 'Riyadh'],
];

const TENCENT: [string, string][] = [
  ['ap-beijing', 'Beijing'],
  ['ap-nanjing', 'Nanjing'],
  ['ap-shanghai', 'Shanghai'],
  ['ap-guangzhou', 'Guangzhou'],
  ['ap-chengdu', 'Chengdu'],
  ['ap-chongqing', 'Chongqing'],
  ['ap-hongkong', 'Hong Kong'],
  ['ap-singapore', 'Singapore'],
  ['ap-jakarta', 'Jakarta'],
  ['ap-seoul', 'Seoul'],
  ['ap-bangkok', 'Bangkok'],
  ['ap-tokyo', 'Tokyo'],
  ['me-saudi-arabia', 'Riyadh'],
  ['na-siliconvalley', 'Silicon Valley'],
  ['na-ashburn', 'Virginia'],
  ['sa-saopaulo', 'São Paulo'],
  ['eu-frankfurt', 'Frankfurt'],
];

export const REGIONS: CloudRegion[] = [
  ...AWS.map(([id, location]) => ({
    cloud: 'aws' as const,
    id,
    name: id,
    location,
    url: `https://dynamodb.${id}.amazonaws.com${id.startsWith('cn-') ? '.cn' : ''}/ping`,
  })),
  ...AZURE.map(([name, location, url]) => ({
    cloud: 'azure' as const,
    id: name.toLowerCase().replace(/\s+/g, ''),
    name: name.toLowerCase().replace(/\s+/g, ''),
    location,
    url: `${url}/latency-test.json`,
  })),
  ...GCP.map(([id, location]) => ({ cloud: 'gcp' as const, id, name: id, location, url: `https://${id}-run.googleapis.com/` })),
  ...ALIYUN.map(([id, location]) => ({ cloud: 'aliyun' as const, id, name: id, location, url: `https://oss-${id}.aliyuncs.com/` })),
  ...TENCENT.map(([id, location]) => ({ cloud: 'tencent' as const, id, name: id, location, url: `https://cos.${id}.myqcloud.com/` })),
];

export type LatencySample = { region: CloudRegion; ms: number | null; samples: number[]; error?: string };

async function timedFetch(url: string, timeout: number): Promise<number> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const started = performance.now();
  try {
    await fetch(`${url}${url.includes('?') ? '&' : '?'}ns=${Math.random().toString(36).slice(2)}`, {
      mode: 'no-cors',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    return performance.now() - started;
  } finally {
    clearTimeout(timer);
  }
}

/** One warm-up request, then `rounds` samples; the minimum is the latency. */
export async function measureRegion(region: CloudRegion, rounds = 3, timeout = 5000): Promise<LatencySample> {
  try {
    await timedFetch(region.url, timeout);
  } catch {
    return { region, ms: null, samples: [], error: 'unreachable' };
  }
  const samples: number[] = [];
  for (let index = 0; index < rounds; index += 1) {
    try {
      samples.push(Math.round(await timedFetch(region.url, timeout)));
    } catch {
      /* a dropped sample is skipped */
    }
  }
  if (samples.length === 0) return { region, ms: null, samples, error: 'timeout' };
  return { region, ms: Math.min(...samples), samples };
}

/** Measure many regions with a small worker pool, reporting each result as it lands. */
export async function measureRegions(
  regions: CloudRegion[],
  onResult: (sample: LatencySample) => void,
  { concurrency = 6, signal }: { concurrency?: number; signal?: AbortSignal } = {},
): Promise<void> {
  const queue = regions.slice();
  const worker = async () => {
    while (queue.length > 0 && !signal?.aborted) {
      const region = queue.shift()!;
      onResult(await measureRegion(region));
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, regions.length) }, worker));
}

export const latencyTone = (ms: number | null): 'good' | 'warn' | 'bad' | 'mute' =>
  ms === null ? 'mute' : ms < 80 ? 'good' : ms < 200 ? 'warn' : 'bad';
