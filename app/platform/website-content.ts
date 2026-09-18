export type WebsiteContentEntry = {
  key: string;
  label: string;
  tag: string;
  def: string;
  multiline?: boolean;
};

// Mirrored in public/wyx-company.html (wyx-admin-overrides script). Elements are
// located by their original (default) text; the static page always keeps the
// original copy and the saved overrides are applied on top at load time.
export const websiteContentRegistry: WebsiteContentEntry[] = [
  { key:"heroTitle", label:"Hero title (lines separated by Enter)", tag:"h1", def:"From great scienceto market value" },
  { key:"heroLead", label:"Hero introduction paragraph", tag:"p.lead", def:"WYX bridges the value gap between biotechnology innovation and capital markets. We integrate clinical development strategy, global regulatory expertise, operational execution, and investor insight—helping sponsors advance assets and helping investors identify their true potential.", multiline:true },
  { key:"strategyTitle", label:"Services section title", tag:"h2", def:"Strategy and executionthat create asset value." },
  { key:"svc1", label:"Service 01 title", tag:"h3", def:"Clinical development strategy" },
  { key:"svc2", label:"Service 02 title", tag:"h3", def:"Global regulatory pathways" },
  { key:"svc3", label:"Service 03 title", tag:"h3", def:"Execution and oversight" },
  { key:"svc4", label:"Service 04 title", tag:"h3", def:"Asset diligence and capital support" },
  { key:"engagementTitle", label:"Flexible engagement title", tag:"h3", def:"FFS, embedded FTE, or milestone-based partnership." },
  { key:"chinaTitle", label:"US–China advantage title", tag:"h3", def:"Experience across the United States and China." },
  { key:"databasesTitle", label:"Platform section title", tag:"h2", def:"Connected databasesfor better execution." },
  { key:"closingTitle", label:"Closing call-to-action title", tag:"h2", def:"Your science deserves a clear path forward." },
  { key:"platformTitle", label:"One Platform section title", tag:"h2", def:"Connected work.Controlled access." },
];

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
