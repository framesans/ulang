// Creates text-safe interface elements and shared inline outline icons.
export function element(tag,text,className) {
  const node=document.createElement(tag);if(text!==undefined) node.textContent=text;if(className) node.className=className;return node;
}
export function button(text,action,className) {
  const node=element('button',text,className);node.type='button';node.onclick=action;return node;
}
export function link(text,href,className) {
  const node=element('a',text,className);node.href=href;node.dataset.route='';return node;
}
const paths={insights:'M4 20h17M7 16v-5M12 16V4M17 16V8',typing:'M3 6h18v13H3zM7 10h.1M12 10h.1M17 10h.1M7 15h10',context:'M5 3h14v18H5zM8 7h8M8 11h5M8 15h8',microphone:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11v1a7 7 0 0 0 14 0v-1M12 19v3M8 22h8',reverse:'M4 8h16l-4-4M20 16H4l4 4',home:'m3 10 9-7 9 7M5 9v12h14V9M9 21v-8h6v8',decks:'M4 5h16v16H4zM7 2h10M8 9h8M8 13h6',create:'M12 5v14M5 12h14',practice:'m9 4 11 8-11 8zM4 4v16',settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M9.5 2h5l.5 3 2 1 2.7-1 2.5 4.3-2.2 2v1.4l2.2 2-2.5 4.3-2.7-1-2 1-.5 3h-5l-.5-3-2-1-2.7 1-2.5-4.3 2.2-2v-1.4l-2.2-2L4.3 5 7 6l2-1Z',audio:'M4 9h4l5-4v14l-5-4H4zM17 8q5 4 0 8M16 11q1 1 0 2',arrow:'M4 12h16M14 6l6 6-6 6'};
export function icon(name) {
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  for(const [key,value] of Object.entries({viewBox:'0 0 24 24',width:'20',height:'20',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'})) svg.setAttribute(key,value);
  path.setAttribute('d',paths[name]??paths.audio);svg.append(path);return svg;
}
