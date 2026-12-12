export const ACCOUNT = 'deadbydaylight.com';
export const DID = 'did:plc:rrbpnmgc4i2nn6naohkdsbhj';
export const ENDPOINT = 'https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed';
export function officialPost(item) {
  const p = item?.post;
  if (item?.reason || !p || p.author?.did !== DID || p.author?.handle !== ACCOUNT || p.record?.$type !== 'app.bsky.feed.post') return null;
  const prefix = `at://${DID}/app.bsky.feed.post/`;
  if (typeof p.uri!=='string' || !p.uri.startsWith(prefix) || !/^[a-z0-9]+$/i.test(p.uri.slice(prefix.length))) return null;
  if (typeof p.record.text !== 'string' || p.record.text.length > 5000 || !Number.isFinite(Date.parse(p.record.createdAt))) return null;
  const ownEmbed=p.embed?.media||p.embed;
  const attachments=Array.isArray(ownEmbed?.images)?ownEmbed.images:Array.isArray(ownEmbed?.items)?ownEmbed.items.filter(i=>i?.$type==='app.bsky.embed.gallery#viewImage'):[];
  const images=attachments.filter(i=>typeof i?.fullsize==='string'&&i.fullsize.startsWith('https://cdn.bsky.app/')).map(i=>({url:i.fullsize,alt:typeof i.alt==='string'?i.alt.slice(0,2000):''}));
  const incompleteImages=Boolean(ownEmbed&&(ownEmbed.$type==='app.bsky.embed.images#view'&&(!Array.isArray(ownEmbed.images)||!ownEmbed.images.length)||ownEmbed.$type==='app.bsky.embed.gallery#view'&&(!Array.isArray(ownEmbed.items)||!ownEmbed.items.length))||attachments.length!==images.length);
  const unsupportedMedia=incompleteImages||Boolean(ownEmbed&&!['app.bsky.embed.images#view','app.bsky.embed.gallery#view','app.bsky.embed.video#view','app.bsky.embed.external#view','app.bsky.embed.record#view'].includes(ownEmbed.$type));
  return {images,unsupportedMedia,id:p.uri.slice(prefix.length), uri:p.uri, text:p.record.text, publishedAt:new Date(p.record.createdAt).toISOString(), source:'bluesky', sourceType:'official_direct', sourceAccount:ACCOUNT, sourceDid:DID, sourceUrl:`https://bsky.app/profile/${ACCOUNT}/post/${p.uri.slice(prefix.length)}`};
}
