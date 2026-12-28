const ink={
  night:"233453", slate:"435c7a", steel:"839fbc", ice:"c6e4f6", cyan:"61d6dc",
  shade:"453435", bark:"815945", wood:"b48358", oak:"e8b367", light:"ffeeae",
  red:"db805d", wine:"904c4e", plum:"996997", pearl:"ffe0d5", rose:"eb9cae",
  pine:"234958", jade:"458b89", leaf:"8db682", mint:"b4edce", violet:"8983c3",
  tide:"325777", deep:"26354b", brass:"c59158", snow:"ecf5ff", cobalt:"5584cd",
  ink:"364368", celadon:"79b5bf", pale:"c3c4ec", iris:"64588b"
};
export const palette=Object.fromEntries(Object.entries(ink).map(([id,v])=>[id,v.match(/../g).map(n=>parseInt(n,16))]));

