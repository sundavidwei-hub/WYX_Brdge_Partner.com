export type WebsiteContentEntry = {
  key: string;
  label: string;
  group: string;
  tag: string;
  /** The wording that ships in public/wyx-company.html, one entry per visible line. */
  original: string[];
};

// Every entry is anchored in public/wyx-company.html with data-wyx="<key>".
// The administrator edits the words of these existing elements in place — the
// wording below is only a fallback copy used when the page source cannot be
// read. Line breaks mirror the layout of the live page, so an editor field maps
// one-to-one onto a line of the public website.
export const websiteContentRegistry: WebsiteContentEntry[] = [
  { key:"heroTitle", label:"Hero title", group:"Hero", tag:"h1", original:["From great science","to market value"] },
  { key:"heroLead", label:"Hero introduction", group:"Hero", tag:"p.lead", original:["WYX bridges the value gap between biotechnology innovation and capital markets. We integrate clinical development strategy, global regulatory expertise, operational execution, and investor insight—helping sponsors advance assets and helping investors identify their true potential."] },

  { key:"strategyTitle", label:"Services section title", group:"Services", tag:"h2", original:["Strategy and execution","that create asset value."] },
  { key:"svc1", label:"Service 01 title", group:"Services", tag:"h3", original:["Clinical development strategy"] },
  { key:"svc2", label:"Service 02 title", group:"Services", tag:"h3", original:["Global regulatory pathways"] },
  { key:"svc3", label:"Service 03 title", group:"Services", tag:"h3", original:["Execution and oversight"] },
  { key:"svc4", label:"Service 04 title", group:"Services", tag:"h3", original:["Asset diligence and capital support"] },

  { key:"engagementTitle", label:"Flexible engagement title", group:"Engagement", tag:"h3", original:["FFS, embedded FTE, or milestone-based partnership."] },
  { key:"chinaTitle", label:"US–China advantage title", group:"Engagement", tag:"h3", original:["Experience across the United States and China."] },

  { key:"databasesTitle", label:"Platform section title", group:"One Platform", tag:"h2", original:["Connected databases","for better execution."] },
  { key:"platformTitle", label:"One Platform section title", group:"One Platform", tag:"h2", original:["Connected work.","Controlled access."] },

  { key:"closingTitle", label:"Closing call-to-action", group:"Closing", tag:"h2", original:["Your science deserves a clear path forward."] },

  { key:"contactEmail", label:"Company email", group:"Contact", tag:"a[mailto]", original:["17317263334@163.com"] },
  { key:"contactPhoneUs", label:"US telephone", group:"Contact", tag:"a[tel]", original:["713-410-3224"] },
  { key:"contactPhoneCn", label:"China telephone", group:"Contact", tag:"a[tel]", original:["17089768512"] },
];

export const websiteContentKeys = websiteContentRegistry.map(entry => entry.key);

export const websiteContentGroups: string[] = Array.from(
  new Set(websiteContentRegistry.map(entry => entry.group)),
);

export function websiteContentEntry(key: string): WebsiteContentEntry | undefined {
  return websiteContentRegistry.find(entry => entry.key === key);
}

/** Joins/splits the newline form used to store multi-line wording as one string. */
export function joinLines(lines: string[]): string {
  return lines.join("\n");
}

export function splitLines(value: string): string[] {
  return value.split("\n");
}

export const headingFontOptions: {label:string; value:string}[] = [
  { label:"Default (Georgia serif)", value:"" },
  { label:"Georgia", value:'Georgia,"Times New Roman",serif' },
  { label:"Times New Roman", value:'"Times New Roman",Georgia,serif' },
  { label:"Palatino", value:'Palatino,"Palatino Linotype","Book Antiqua",Georgia,serif' },
  { label:"Songti (宋体)", value:'"Songti SC","STSong",Georgia,serif' },
  { label:"Kaiti (楷体)", value:'"Kaiti SC","STKaiti",Georgia,serif' },
];

export const bodyFontOptions: {label:string; value:string}[] = [
  { label:"Default (Arial sans-serif)", value:"" },
  { label:"Arial", value:'Arial,"Helvetica Neue","PingFang SC",sans-serif' },
  { label:"Helvetica Neue", value:'"Helvetica Neue",Arial,"PingFang SC",sans-serif' },
  { label:"PingFang (苹方)", value:'"PingFang SC","Helvetica Neue",Arial,sans-serif' },
  { label:"Verdana", value:'Verdana,Geneva,"PingFang SC",sans-serif' },
  { label:"Tahoma", value:'Tahoma,Verdana,"PingFang SC",sans-serif' },
];
