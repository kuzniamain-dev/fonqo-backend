export interface DeviceInfo {
  browser: string | null;
  system: string | null;
}

export function describeDevice(userAgent?: string | null): DeviceInfo {
  if (!userAgent) return { browser: null, system: null };
  const ua = userAgent.slice(0, 300);

  let browser: string | null = null;
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/OPR\//.test(ua)) browser = 'Opera';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Chrome\//.test(ua)) browser = 'Chrome';
  else if (/Safari\//.test(ua)) browser = 'Safari';

  let system: string | null = null;
  if (/iPhone|iPad|iPod/.test(ua)) system = 'iOS';
  else if (/Android/.test(ua)) system = 'Android';
  else if (/Windows/.test(ua)) system = 'Windows';
  else if (/Mac OS X|Macintosh/.test(ua)) system = 'macOS';
  else if (/Linux/.test(ua)) system = 'Linux';

  return { browser, system };
}
