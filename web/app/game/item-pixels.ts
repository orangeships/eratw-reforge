// Pixel masters. Rows are separated by /, "." is transparent. Each sprite
// is centred in 16 × 16 with one pixel reserved for its dark outer contour.
// a–d are local light → shadow, other letters use the shared material colours.
const pot = "/.aaaaaaaaaa/.abbbbbbbbc/..bbwwwwbc/..bbwbwwbc/..bbwwwwbc/...cccccc";
const sprites: Record<string, string> = {
  doll: ".....yy/....byyb/...dkkkkd/..dkkkkkkd/..dkwwwwkd/..dkwkkwkd/..kdwppwdk/...abwwba/..aabwwbaa/.abbbyybbba/abbpyyyypbbc/.cccccccccc/..yyyyyyyy",
  egg: "...aaa/..awabc/.awabbcc/.aabbbcc/abbbbcccd/abbbbcccd/bbbbccccd/bbbccccdd/.ccccddd/..cdddd",
  wand: ".........aa/........awbb/.......awbbc/.......abbcc/......ssbcc/.....bbsd/....babc/...babc/..bybc/.babc/abrc/bbc/.d",
  clip: "..ss....ss/.swss..swss/.saas..saas/..bb....bb/..cc....cc/.c..c..c..c/.s..s..s..s/w....ss....w",
  can: "..sssss/.swwwwss/.ccccccd/.aabbbcc/.awabbcc/.awabbcc/.aabbbcc/.aabbccc/.ccccccd/.abbbbcc/.swwwwss/..sssss",
  beads: ".........yy/........y..y/....aa..y..y/...awbb..yy/...abbc.y/....ccy..aa/..yy....awbc/.y......abbc/abb..yy..cc/abbcy..y..y/.cc....yyy",
  pump: "...sssss/.....s/....ccc/...sssss/..awwaabc/..awabbbc/..aabbsbc/..abbbbcc/..abbbssc/..abbbbcc/..abbbssc/..ccccccd",
  case: "....ssssss/...sd....ds/.aaaaaaaaaaaa/abbbybbbbbybbc/abbbybbbbbybbc/ccccycccccyccd/ddddydddddyddd/abbbbbbbbbbbcc/abbbbbbbbbbbcc/cccccccccccccd",
  mask: ".bbbb.....bbbb/abbbbbbbbbbbbc/awbbbbcccbbbcc/abccccbbbccccc/.bcccb...cccd/..ddd.....dd",
  rope: "...bbbbbbb/..baaaaaabc/.ba..bbb..bc/.bacb...babc/.bacb...babc/.bacb...babc/.bacb...babc/.bacbbbbcbcc/..bbbbbbbbc/..c..ccc.c/.b......c/aa......bb",
  strap: "...ccccccc/.cd.......dc/abbbbbbbbbbbc/abbbbyyybbbbc/ccscysssycscc/.dddysssyddd/.....yyy",
  meter: "....ccccc/...caaabbc/..cabbbbbb/..cbycycyc/...bcbcbc/.aabbbbbbbb/abiiiiiiiibc/abigigigiibc/abigigggiibc/bciiigiiiicc/bbcccccccccc/ccbbbybbrbcc/.dddddddddd",
  mat: "...aaaaaaaaa/..awbbbbbbbbc/.awbbbbbbbbbcc/abbbbbbbbbbbcc/abbbbbbbbbbbcd/bccccccccccccc/cwwwwwwwwwwwwc/cabbbbbbbbbbbc/.cccccccccccc",
  mirror: "....yyyyy/...ytwaaayt/..ytwwaabbtt/..ytwaabbbtt/..ytaabbabtt/..ytabbabbtt/..ytbbabbbtt/..ytbabbbctt/...ytbbbcct/...utytyttu/..u..y.y..u/.u..tt.tt..u",
  dress: "...aa....aa/..abawaawaba/.abbbaaaabbbc/abbcbbaabbbbbc/.ccbbbbbbbbcc/...cbbyybbc/...wwwwwwww/..abbwwwwbbc/..abbwwwwbbc/.abbbwwwwbbbc/abbbbwwwwbbbbc/wwwwwwwwwwwwww/.cccccccccccc",
  net: ".....aaaaaa/....aw.aa.ab/...aw.aa.a.b/...a.a..a.ab/...aa..a.ab/....aaaaab/....t.bbc/...yt..c/..yt/.yt/yt/t",
  saw: "..........ss/.........swws/........swss/.......swss/...sss.swss/..s..sswss/..s.aabss/.aaabbbcd/abkbbkbcc/abkbbkbcc/.ccccccd/..sssss",
  book: "..aaaaaaaaa/.abbbbbbbbbc/abdbbbbbbbbc/abdbbbbbbbbc/abdbbbbbbbbc/abdbbbbbbbbc/abdbbbbbbbbc/abdbbbbbbbbc/abcccccccccc/adswwwwwwwwd/cswwwwrrwwwd/.dddddrddddd",
  apron: "....aaaa/....b..c/....b..c/...aabbbc/...abbbbc/aa.abbbbc.aa/..abbbbbbc/..abwwwwbc/..abwwwwbc/.abbbbbbbbc/.abbbbbbbbc/.cccccccccc",
  nurse: "....wwwww/....wrrrw/....wwrww/..wwwbbwww/.wwwwwbwwww/.bwawwrwawb/...wwwwww/...wwwrww/..wwwwwwww/..wwwwrwww/.wwwwwwwwww/.bbbbbbbbbb",
  santa: "...ww....ww/..abbw..wabb/.abbbwwwwbbbc/abbbbbwwbbbbbc/wwcbbbyybbbcww/...kkkyykkk/...abbwwbbc/..abbbwwbbbc/..abbbwwbbbc/.abbbbwwbbbbc/abbbbbwwbbbbbc/wwwwwwwwwwwwww/.ssssssssssss",
  armor: "....ss..ss/...abb..bba/.aaabc..cbbaa/abbcbbyybbcbba/ccdcbbbbbbcddc/bb.cissssic.bb/cc.cbbyybbc.cc/ss.cabbbbac.ss/...cbbccbbc/..scccyycccs/..abbc..cbba/..ccc....ccc",
  mortar: ".........tt/........tyt/.......tyt/......tyt/.....tyt/aaaaaaaaaaaaa/abbbbbbbbbbbc/.abbwbbbbbbc/.abbbbbbbbcc/..abbbbbbcc/...ccccccc/..abbbbbbbc/..ccccccccc",
  keys: ".aaaaaaaaaaaa/abrrbyybggbbbc/abbbbbbbbbbbbc/bddddddddddddc/bwkwkwkwkwkwwc/bwkwkwkwkwkwwc/bwswswswswswwc/bwswswswswswwc/.cccccccccccc",
  piano: "...bbbbbbbbb/..baabbbbbbbc/.baabbbcccccd/baabccccccccd/bbbcccccccccd/bcccyyyyyyycd/bwkwkwkwkwkwc/bwswswswswswc/bwwwwwwwwwwwc/cdddddddddddd/.c..c......c/.c..y......c/.d.........d",
  guitar: "..........ty/.........tyy/.........ty/.....bb.ty/....babbt/....bbbtcc/..bbcbtbbc/.babbkbbc/baabkkcc/babbbbc/bbbbbbc/.bbbcc/..ccc",
  horn: "...........a/.....y.y..ab/.....t.t.abb/yyyaaaaaabbc/...bcbcbabbc/..abababccbc/..b.b.b.b.cc/..abbbbbc..c/...ccccc",
  violin: "..........bb/.........byc/........tc/.......tc/....bbtcbb/....batbbc/.....tbcc/..bbtb..c/.babkybb/baabbbbc/bbbkbbc/bbkccc/.cc",
  umbrella: "......y/.....tat/...aabaabt/..awabbbaac/.aabbbaabbcc/abbbbbbabbccc/c..cc.t.cc..c/......t/......t/......t/....y.t/....yty/.....t",
  rod: ".........aa/.......aa.t/.....aa...t/....ab....t/...ab.....s/..ab......r/..bc......w/.ab.......s/.tyy......s/ttycy...s.s/utyy.....s/u",
  pool: "...aaaaaaaa/...abbbbbbca/.abiiiiiiiiab/abiiwwiiiwiibc/abiiiiiiiiiibc/baabbbbbbbbaac/bbbaaaaaaaabbc/ccbbbbbbbbbbcc/.cccccccccccc",
  blender: "...cccccc/...aaaaaa/..ssssssss/..wiwwiwwiss/..wiwiwiwi.s/..wbbbbbbiss/...abbbbc/...cyyyyc/...ssssss/..abbbbbbc/..abwwbrbc/..cccccccd",
  potion: "....tttt/....uyyt/...swwwws/....wiis/....wiis/...wiwwis/..wiiiiibs/.waabbbbbcs/.wawbbbbbcs/.wabbbbbbcs/.sbbbbbbccs/..sbcccccs/...ssssss",
  pills: ".ssssssss/waaaaaaaas/wabbbabbas/wabbcabcbs/waaaaaaaas/wabbbabbas/wabbcabcbs/waaaaaaaas/wabbbabbas/wabbcabcbs/.ssssssss",
  pack: ".bcbcbcbcbcb/.aaaaaaaaaab/.abbbbbbbbc/.abbwwwwbbc/.abwbbbbwbc/.abwbbbbwbc/.abwbbbbwbc/.abbwwwwbbc/.abbbbbbbbc/.cccccccccd/.bcbcbcbcbc",
  vial: "....tttt/....uyyt/...swwwws/....wiis/....wiis/....wibs/....wibs/....wabs/....wabs/....wabs/....sbcs/.....ss",
  jug: "....aaaa/....bccc/....bbbc/....abbc/...bbbbbc/..ayyyyyyc/.atbbybbbtc/.abbbbbbbbc/.abwwwwwbbc/.abwwywwbbc/.bbwwwwwbcc/.bbbbbbcccc/..cccccccc",
  wine: "....yyyy/....uttu/....abbc/....abbc/...abbbcc/..abbbbbcc/..abbbbbcc/..abwwwwbc/..abwywwbc/..abwwwwbc/..abbbbbcc/..bbbbbccc/..cccccccd",
  bottle: "...sssss/...wwwws/....wis/....wis/...wiwis/..wiwwwis/..wbbbbbs/..wabbbcs/..wabbbcs/..sabbbcs/..sbbbbcs/..sbccccs/...sssss",
  card: "..aaaaaaab/.ayyyyyyybc/.aybbbbbybc/.aybbbbbybc/.aybbbbbybc/.aybbbbbybc/.aybbbbbybc/.aybbbbbybc/.aybbbbbybc/.aybbbbbybc/.ayyyyyyybc/..cccccccd",
  candy: "....aaaaa/a..abbabbc..a/ab.abbabbc.ab/abcbbaabbbcab/bbcbbaabbbcbb/cc.bbaabbc.cc/c..cbbabc...c/....ccccc",
  basket: "....ttttt/...t.....t/..t..fff..t/..ggfg..rrr/.aabgggrwrr/.abbbyyrrro/tttttttttttt/tytytytytytu/.ytytytytyu/.tytytytytu/..uuuuuuuu",
  bag: "...baababb/....abbcc/....uyyyu/...abbbbbc/..aabbbbbbc/.awbbbbbbbc/abbbbyybbbbc/abbbtyytbbbc/abbbbyybbbcc/bbbbbbbbbccc/.cccccccccc",
  gift: "..yy....yy/.y..y..y..y/..yyyyyyyy/aaaaayyaaaaa/abbbbyybbbbc/cccccyyccccd/.abbbyybbbc/.abbbyybbbc/.abbbyybbbc/.bbbbyybbcc/.ccccyycccd",
  theatre: ".aaaaaaaaaaa/abbbbyyybbbbc/actttttttttbc/abcwiwwwwicbc/abcwwoyyywcbc/acwiiiyiiiwbc/bcffgggffggbc/bctttttttttbc/bbbbbbbbbbbbc/..tt.....tt/..uu.....uu",
  bar: "....ttuttutt/...tyttyttut/...ttuttutt/...uussssss/..sswwwwsbc/..aabbbbbbc/..abyyyybbc/.abbbbbbbc/.abyyyybbc/.abbbbbbcc/.cccccccc",
  heart: "..aaa...aaa/.awabb.abbbc/awaaabbbbbbbc/aabbbbbbbbbbc/abbbbbbbbbbcc/.bbbbbbbbbcc/..bbbbbbbcc/...bbbbbcc/....bbbcc/.....bcc/......c",
  pudding: "....tttt/..ttouuutt/..aaaaaabb/..abbbabcc/.aabbbbbbbc/.abbbbbbbbc/ssbbbbbbcccss/swwwwwwwwwwws/.sssssssssss",
  cookie: "....aaaa/...abbbbbba/..auubbbuba/.abbbubbbbbc/.abbbbuubucc/.abbubbbbbbc/.abbuububbbc/..bbbbbuccc/...bbbbccc/....cccc",
  cake: ".....gg/....rgrr/...rwrrr/....rrr/...wwwww/..wwppwww/.wwwwwwwww/waawabbwbbw/bbbbbbbbbbc/wwwppppwwww/bbbbbbbbbbc/ccccccccccc",
  charm: "....yy/..yy..yy/..y.yy.y/...yyyy/..aaaaaa/.abbwwbbc/abbbbbbbbc/abbywyybbc/abbbwbbbbc/abyywyybbc/abbbwbbbbc/abbbbbbbbc/cccccccccd",
  trap: ".b........b/.bb......bb/.b.b....b.b/..b.b..b.b/..b..bb..b/.bbbbbbbbbb/abkbbkykbkbc/abkbbkykbkbc/abkbbkykbkbc/cccccccccccd",
  broken: "..........b/...a..a..bc/..aba.b.acc/.abbba.bb.c/abc.cb.bc.c/cb..ct.b..c/c....t..c/.....t/....t/....t/..y.t/..yty",
  shovel: ".........aaa/........a..b/........bcc/.......tb/......tb/.....tb/....tb/.ssssb/siwwss/swwsss/swsss/sss",
  cabbagePot: "...ggg.gg/..gfggggfg/.gggfggfgfg/.gffgfgfffg/..ffgfgfff/...ffgfff/....ffff" + pot,
  berryPot: "...gg.ggg/...gfgfgff/..gggfg.ggg/.rrr.g..fr/rryr.g..rr/.rr..g/..r..g" + pot,
  radishPot: "....gg..gg/..ggfg.gfg/.gffgfffgg/..ffggfg/...ffgfg/....www/....iww" + pot,
  vinePot: "......gggt/..ggg.fgft/..fffgf..t/.g...ff..t/.fg..ff..t/..gfff...t/.....g...t" + pot,
  tomatoPot: ".....fg.gg/...ggfggfg/..gfgf.ffg/.orr.g..rr/rrwr.g.rwr/.rr..g..rr/.....g" + pot,
  onionPot: "....g.g/...gg.g.g/..g.g.gg.g/..g.g.fg/....gfgg/....tyt/....yty" + pot,
  melonPot: ".......gggg/..gg..gffgf/..ffggf..f/.gg..g...gg/gffg.fgggfg/.fg..f..gfg/....gf...f" + pot,
  auberginePot: ".....ggg/..gggffg/.ggffg..gg/..fg.g..gf/..bb.f..bc/.abc.f.abc/.bc..f..c" + pot,
  potatoPot: "...gggg/...gffg/..gggfgggg/.gffgf.fgfg/..gg.f..ff/..ffgfggg/.....f" + pot,
  squashPot: "...gg..ggg/.ggfg.gfffg/.ffggff.gf/..gf.g/.ooyof.gg/oyoootgffg/.ootof..f" + pot,
  wheatPot: ".....y...y/..y.yy..yy/.yy.yt..yt/.yt.gt.ggt/..g.gg.gfg/..fgfgfgf/....fgfg" + pot,
  greensPot: "..gg..ggg/..ggg.gfg/.gfgg.gfgfg/.gfggwgggfg/..fgwwgfgf/...fwgwwf/....wwww" + pot,
  carrotPot: ".....gg/..g.gfg..g/.gfg.f.gfg/..gg.gggf/....fgfg/....ooo/.....ot" + pot,
  leekPot: "...g....g/.g.gg..g.g/..g.gg.gfg/..gf.g.gfg/...g.w.gf/...w.w.w/....www" + pot,
  seed: ".....gg...gg/....gffg.gffg/.....ffgggff/.......gf/..ggg..g/..fffg.g/....fffg" + pot,
  mochi: "...ggggg/..gfgfgfgf/.gfgggfgffg/gffggggfffg/gfwwwwwwffg/fwwwwwwwwff/.wwsssssww/..sssssss",
  cone: ".....aaa/...aawbbba/..awbbbbbbc/..abbbbbbbc/.abbcbccbbbc/..ccccccccc/...tytytyt/...ytytytu/....tytyu/....ytytu/.....tyu/.....ytu/......u",
  paper: ".aaaaaaaaaa/.awwwwwwwas/.awtttwwwss/.awwwwwwsis/.awtttttwws/.awwwwwwwws/.awtttttwws/.awwwwwwrrs/.awtttwrrws/.awwwwwwrrs/.ssssssssss",
  cup: "....s..s/...s..s/....s..s/..ssssssss/.saaaaaaaas/.sbbbbbbbcsyy/.wwwwwwwwww.y/..wiwiwiwiwy/..wwwwwwws/ss.ssssss.ss/.wwwwwwwwww/..ssssssss",
  cubes: "....wwww/...waaaas/...waaaas/wwwwaaass/waaasswwww/waaasswaaas/waaasswaaas/ssssssaaass/......sssss",
  crystal: "......a/.....waa/....waabb/...waabbcc/..waabbbccc/..waabbbccc/..aaabbbccd/..aabbbccdd/...abbbccd/....bbccd/.....bcd/......c",
  cabbage: "....aaa/...abbbba/..abbabbbc/.aabbabbabc/ababbcbbabcc/abbabcbabbbc/abbabccbbbbc/.bbbacbbbbc/..bbbabccc/...ccwccc",
  berry: ".....g/...ggfggg/.ggfgffgfg/.aabggbbbc/awbbybbybbc/abbybbbbbcc/abybbbybbcc/.bbbybbycc/..bybbbcc/...bbycc/....bcc",
  radish: "...gg.g..gg/...fgfg.ggf/....fgfggf/.....ggg/...aaaaaa/..awbbbbbc/..abbbbbcc/..bbbbbbcc/...bbcccc/....cccc/.....c/......c",
  cucumber: ".........gg/........gaa/.......abbc/......abbcc/.....aabcb/....abbcbc/...abbbcc/..aabbbc/.abbabc/abbbcc/bbbcc/.cc",
  tomato: "......g/....ggfgg/..aaafffbbb/.awbgfffgbbc/awabbbbbbbbbc/aabbbbbbbbbbc/abbbbbbbbbbcc/bbbbbbbbbbbcc/.bbbbbbbbbcc/..ccccccccc",
  onion: ".....gf/.....fg/....taa/...aabbb/..awbabcc/.aabbaabcc/awabbaabbcc/aabbaabbccc/abbaabbcccc/.bbaabbccc/..ccccccc/....ttt",
  melon: "....gggf/....g...f/..aababbc/.abagbabgc/abaagbbaagc/abaagbbabgc/abaagbbabgc/cbaagbbabgc/.cbagbabgc/..ccgcbcc",
  aubergine: ".........g/.......ggg/......gfggf/......gbbfc/.....abbbcc/....aabbbc/...awbbbbc/.aawbbbbc/awbbbbbc/abbbbbcc/bbbbbcc/.cccc",
  potato: "...aaaaaaa/..awbbbcbbc/.aabbbbbbcbc/abbbcbbbbbbc/abbbbbbbcbcc/bbcbbbbbbcc/.bbbbbbccc/..cccccc",
  pumpkin: ".......t/......f/..aaaafaaa/.ababbabbabc/aababbabbabcc/abbabbabbabbc/abbabbabbabbc/bbcbbcbbcbbcc/.ccbbcbbcccc/...cccccc",
  grain: "........aa/.....aa.abc/.....bbabc/....a.btc/....bbtyaa/..aa.btybc/..bbtya/..abtybc/.a.tyc/.btbc/.t/t",
  carrot: ".........g.gg/.......ggfgfg/........fggffg/......aabgfgg/.....awabbc/....aabbcbc/...abbbbcc/...abbbcc/..abcbcc/.abbcc/.abc/..c/.c",
  leek: ".........g.g/........fg.g/.......ggfgg/......fgfgff/......ggfg/.....aggf/....abgf/...aabf/..wwbs/.wwws/wwws/wws",
  pendant: "y.........y/.y.......y/..y.....y/...y...y/....yyy/....yty/...yaaby/..yawbbcy/..yabbbcy/...ybbcy/....ycy/.....y",
  portal: "..p.......p/.rrp.....prr/..rrrrrrrrr/.abcdkkkdcba/abcdwwrwwwdcba/bcdwwrkrwwwdcb/.bcdwwrwwwdcb/..bcdkkkdcb/...rrrrrrr/..rr.....rr/..p.......p",
  drops: "......a/.....aa/....aabb/....awbb/.....cc/..a......a/.aa.....aa/aabb...aabb/awbbc..awbbc/abbbc..abbbc/.ccc....ccc",
  pillow: "aa........aa/awabbbbbbbabc/abbbaaaaaabbc/.abbbbbbbbc/abbbbbbbbbbbc/abccccccccbbc/cc........cc",
  robe: "..aa....aa/.abba..abba/abbabaababbc/abcabbbbabcc/abc.babbc.bc/abc.cyyyc.bc/abc.abbbc.bc/cc..abbbc.cc/...abbbbbc/..abbbababc/.abbbababbbc/..ccc...ccc",
  orb: "....aaaa/...awbabbba/..awaabbbbc/.awaaabbbbbc/.aaabbbbbbbc/.abbbbbbbccc/.abbbbbbcbcc/..bbbbccbcc/...bbbcccc/....ccccc",
  roll: "..aaaaaaa/.awabbbbbbc/abbbbccccbbc/abbcaaaacbbc/abca.cc.acbc/abca.cb.acbc/abbcaaaacbbc/.abbccccbbbc/..abbbbbbbbc/....ccccccc",
  feather: ".........aaa/.......aabbc/......aaabbc/.....aabwbcc/....aabwbbc/.....bwbbcc/..aabwbbcc/..abwbb/...wbbbc/..wccc/.w/s",
  skewer: "...........t/........rrt/.......raarr/......tbbbc/....aattcc/...raarr/..tbbbc/.aattcc/raarr/bbbc/tcc/t",
  mug: "..www.ww/...wwwwwww/.wwwwwwwww/.wbbbbbbbsss/.wabwbbbbs..s/.wabwbbbbs..s/.wabwbbbbs..s/.wabwbbbbsss/.wbbbbbbbs/.sssssssss",
  mushroom: "....aaaa/..aawbbbbb/.awwbbwwbbc/.abbbbwbbbc/abwwbbbbwwbc/abwwbbbbbbbc/bccccccccccc/....wwws/....wwws/...wwwwws/...swwwws/....ssss",
  root: "....gg..gg/.....fgfg/......fg/.....aba/....aabb/...awbc/...abbc/..bcbbc/.b..bbbc/b...bc..c/...b..c/..b...c",
  claw: "..........a/.........aa/........aab/.......aabb/......aabbc/....aaabbc/..aaabbbcc/.awbbbbcc/.abbbbcc/..ccccc",
  herb: ".......a/.....aaa/.....abc...aa/.aaa.abc.aabb/.aabc.cb.abbc/..abc.b.bccc/...cc.bbc/aa...bb..abb/abc..b.abbbc/.cc.bb.cccc/...bb/..b",
  scale: ".....a/...aaabb/..awwabbc/.awabbbccc/.aabbbbccc/.abbbbcccd/..bbbcccd/...bbccd/....ccd/.....d",
  log: "...tttttttt/..ubbbbbbbbc/.uaytbbbbbbcc/uyyyytccccccc/uyttytbbabbcc/uytyytbbbbccd/uyyyytcccccd/.utttuuuuuu",
  flower: "...aa..aa/..aba..aba/.aaabbbbaaa/..bbbyybbb/.aabyyyybaa/.bbbcyycbbb/...abbbba/...bbgfbb/..gg.g/.gffgg/....fgfgg/.....gfff/.....g",
  drop: "......a/.....aa/.....aab/....aabb/...awabbc/..awabbbbc/.awabbbbbcc/.aabbbbbbcc/.abbbbbbbcc/..bbbbbccc/...cccccc",
  honey: "...tttttt/..tyyyyyyt/...uuuuuu/..swwwwwws/.waabbbbbbs/.wabbbbbbcs/.swwwwwwwws/.swwyyytwws/.swwwwwwwws/.sbbbbbbbcs/..ssssssss",
  fruit: ".....tgggg/...aatfffbb/..awarbbbbbc/.awabbbbbbbc/.aabbbbbbbcc/.abbbbbbbbcc/..bbbbbbccc/...bbbcccc/....bbccc/.....ccc",
  shoot: "......g/.....gg/....gggf/....tggf/...ttttff/..attttbc/..baattbc/.abbaaabbc/.bbbaaaabc/abbbbbbaabc/bbbbaaaabcc/..ccccccc",
  bone: "........aa/.......awba/.......abbca/......abbabc/.....abbccc/....abbc/...abbc/.aabbc/awbbc/abbcbc/.cabbc/..ccc",
  stone: "......aaa/....aaabbc/...awabbbcc/..awabbbbbbc/.aaabbccccbc/abbbbccbbccc/bbbbccbbcccd/cccccbbcccdd/.cddddddddd",
  pile: ".....a/....aba/...abbba/....bbbc/..aabbbcc/.abbbbcbbc/.bbccccccc/aaabbbbbbbbc/bbbbbbbccccc/.ccccccccc",
  ghost: ".........a/........ab/......aabc/....aabbbc/...aabbbcc/..awbbbbbbc/.awbbbkbkbc/.aabbbkbkbc/.abbbbbbbcc/..bbbbbccc/...cccccc",
  bamboo: ".......aaa/......awbc/.....awbbc/....yyybc/....abcyggg/...abc.gfff/..yyy.gg/..abcy/.abc/abc/bc",
  crock: "...tttttt/..tyyyyyyt/..uuuuuuuu/...aaaaaa/.aabbbbbbcc/awbbbbbbbbcc/abbbbbbbbbcc/bccttttttccd/bbyyyyyyyycc/bbbbbbbbbbcc/.bbbbbbbbcc/..cccccccc",
  grape: ".....tgggg/...tt.gffg/.aa.aa.aa/abbabbabbc/bbcbbcbbcc/.aabaabbc/.abbabbcc/..bbcbbc/...aabbc/...abbc/....cc",
  wrap: "..grfggg/.grrrfyro/ggoyyrrfrg/aarrrgoyaa/bbaaggaabbc/.bbaaaabbc/.bbbaabbcc/..bbabbcc/..bbbccc/...bbcc/....cc",
  leg: "........aa/......aabbbc/....aaabbbbc/...awbbbbbbbc/...abbbbbbbcc/...bbbbbbccc/...cbbbbccc/..swcccc/.wws/wwws/ssws/..s",
  steak: "...aaaaa/..awbbbbaaa/.awbwwbbbaba/awbwbbwbbaabc/abbbwwbbabbbc/bbbbbbbabbbbc/baaaaabbbbcc/.bbbbbbbbcc/..cccccccc",
  frog: "..aa....aa/.awba..awba/.akbaaaakba/.abbbbbbbbc/abbbbbbbbbbc/abccccccccbc/.bwwwwwwwwc/abawwwwwwabc/bbcwwwwwwcbb/cc........cc",
  fish: "........a/...aabbbbc...a/..awbbbbbbc.aa/.akbbabcabbabc/abbbbabcbbbbc/.ssswabbsscsab/..sswwsbcc..bb/.....cc......c",
  bug: "...t.....t/....t...t/....ccccc/..b.bwbwb.b/...bcccccb/..aabbdbbbc/.tawbbdbbbct/..abbbdbbbc/.tbbbcdcbcct/..tcccdccct/.t..ccccc..t",
  bomb: ".........y/......tt.oyo/.....t...y/....sss/...aabbba/..awbbabbc/.awbbawabbc/.aabwwwbbbc/.abbbawabbc/..bbbaabcc/...bbcccc",
  flame: ".....b/.....bb/..b..abb/..bbaabb..b/.abbaaabbbb/.abbyaabbbc/abbyyyabbbc/abyywyyabbc/abyywyyabcc/.bbyyybbcc/..ccccccc",
  head: "....ssssss/...saabbbbs/..sabbbbbbcs/.sabkkkkbbccs/.sbkyykyykbcs/.sbkkkkkkkbcs/..sbbbbbbbcs/...ccsssccc/....sbsbs",
  scroll: ".yyyyyyyyyy/.tabbbbbbbt/.uwwwwwwwsu/..wtttttws/..wwwwwwws/..wtttwwws/..wwwwwwws/.tabbbbbbbt/.yyyyyyyyyy/.uuuuuuuuuu",
  tablet: "....aaaa/...abbbbc/..abbbbbbc/..abssssbc/..abbssbbc/..abssssbc/..abbssbbc/..abbbbbbc/.aaaaaaaaaa/bbbbbbbbbbbc/cccccccccccd",
  crown: ".....y/....yyy/y....y....y/yy..yyy..yy/ybyybbbyyby/ybbbbwbbbby/ybbbwawbbby/tyyyybyyyyt/tybyyyyybyt/ttttttttttt",
  shrine: ".....rr/....rrrr/...rrkkrr/..rryyyyrr/.rrtwwwwtrr/rrrtwyywtrrr/...twyywt/...twwwwt/..tyyyyyyt/.tttttttttt/..t......t",
  tub: "..s..s..s/...s..s..s/.aaaaaaaaaaaa/abiiiiiiiiiibc/aabbbbbbbbbbbc/babcbabcbabcbc/ssssssssssssss/babcbabcbabcbc/babcbabcbabcbc/.cccccccccccc",
  bed: "..........tt/.......wwwtyt/.....wwwwstyt/...aaaaaaaatt/.aabbbbbbbact/ttbbbbbbaccct/tytbbbaccc..t/tyyttccc/tyyttt/t...t",
  board: "..........tt/.........t.t/..aaaaaaaat/.abbbbbbbbc/abbbbbbbbcc/abbbccbbccc/abbcbbbcccc/abbbbbccccd/ccccccccdd",
  table: ".......bbbb/.bb...btttc/.bb...bbbbc/.bb....b..c/..aaaaaaaac/.abbbbbbbbc/bbbbbbbbbbc/c.t....t..c/..t....t/..u....u",
  sofa: "..aaaaaaaaaa/.abbbccbbbbbc/.abbbyybbbbbc/aabbbccbbbbaaa/abbccccccccbbc/abbabbbbbbabcc/bbcbbbbbbbcbcc/cccccccccccccc/.u..........u",
  broom: "...........t/..........t/.........t/........t/.......t/.....yyt/....ayy/...ababy/..ababbb/.ababbc/ababcc/.bcc",
  ring: "....iiwwi/...iwwiwii/....iwiib/..yaayyyy/.yya...ayy/ay.......by/ay.......by/by.......by/.by.....by/..byyyyyb/...bbbbb",
  milk: "...rrrrr/...rpppr/....wws/....wws/...wwwss/..wwwwwss/..wwwwwss/..wiiiiis/..wirrris/..wiiiiis/..wwwwwss/..wwwwwss/...sssss",
  wall: ".aaaaaaaaaaa/.abbcabbcabbc/.abbcabbcabbc/.cccccccccccc/.bcabbcabbcac/.bcabbcabbcac/.cccccccccccc/.abbcabbcabbc/.abbcabbcabbc/.cccccccccccc",
  coat: "....aaaa/...abbbbc/..abckkkbc/..abkkkkbc/..aabbbbac/.abbbcybbbc/abbcbcbbcbbc/abc.bcybc.bc/abc.bcbbc.bc/cc.abcybbc.cc/...abcbbbc/...ccccccc",
  weather: ".aaaaaaaaaa/.awwwwwwwwb/.awoyowwwwb/.awyoyiwwwb/.awowiiiwwb/.awiiiiiiwb/.awwwwwwwwb/.awsssssswb/.awwwwwwwwb/.awsssswwwb/.cccccccccc",
  key: ".......aaaa/......awbbba/......ab..bc/......ab..bc/.....aabbbbc/....ab.cccc/...ab/..abb/.ab.bb/abb..c/.bb/..c",
};

const stamps: Record<string, string> = {
  blade: "....#/...#./#.#../.#.../#.#..",
  cup: "...../####./#.###/.###./#####",
  letter: ".###./#...#/#####/#...#/#...#",
  music: "..###/..#.#/..#../###../##...",
  fish: "...../.##.#/#####/.##.#/.....",
  cross: "..#../..#../#####/..#../..#..",
  axe: "..###/.#.##/..#.#/.#.../#....",
  one: ".#./##./.#./.#./###",
  two: "###/..#/###/#../###",
  three: "###/..#/###/..#/###",
  four: "#.#/#.#/###/..#/..#",
  five: "###/#../###/..#/###",
  six: "###/#../###/#.#/###",
  seven: "###/..#/.#./.#./.#.",
  eight: "###/#.#/###/#.#/###",
  nine: "###/#.#/###/..#/###",
  ten: "#.###/#.#.#/#.#.#/#.#.#/#.###",
  up: "..#../.###./#####/..#../..#..",
  down: "..#../..#../#####/.###./..#..",
  star: "..#../..#../#####/.###./.#.#.",
  leaf: "...##/.####/.##.#/..##./##...",
  heart: ".#.#./#####/#####/.###./..#..",
  moon: ".##../##.../##.../##..#/.###.",
  cloud: "..##./.####/#####",
  eye: ".###./#.#.#/.###.",
};

const ramps: Record<string, string[]> = {
  red: ["#ffb47c", "#f55342", "#a3273f", "#601f37"],
  rose: ["#ff9fae", "#e73d70", "#962955", "#562143"],
  pink: ["#ffe4da", "#ff98bd", "#ca5186", "#823966"],
  coral: ["#ffdda1", "#ff8059", "#bc4740", "#802f36"],
  orange: ["#ffdb68", "#ff9024", "#c14720", "#792635"],
  gold: ["#fff59c", "#ffc73e", "#cb7723", "#7f402e"],
  amber: ["#ffc873", "#c47a38", "#88432c", "#532136"],
  sand: ["#fff1c1", "#e9bf82", "#b17c53", "#72413d"],
  lime: ["#f3ff9c", "#b7db41", "#659837", "#2c6134"],
  green: ["#c5f680", "#69c34a", "#31813d", "#1b4a39"],
  mint: ["#bbffe6", "#55e3a7", "#24a386", "#15616b"],
  teal: ["#92fff4", "#28b7ba", "#1c6b89", "#193e60"],
  ice: ["#fffefa", "#c3ebff", "#79b1e0", "#496398"],
  blue: ["#89e4ff", "#4d99ec", "#384eb4", "#283777"],
  violet: ["#ebbbff", "#b477ed", "#7847b8", "#432974"],
  black: ["#a7b5ce", "#5b627d", "#393353", "#221b37"],
};
const material: Record<string, string> = {
  w: "#fffdea", y: "#ffda61", r: "#ef4356", i: "#7fd9f4", g: "#8cd651",
  f: "#338458", s: "#8a9cbe", t: "#c48241", u: "#76402a", k: "#231b35",
  o: "#ff952f", p: "#ff96ab",
};

type Paths = { fill: string; d: string }[];
const cache = new Map<string, Paths>();

/** One SVG path per colour, independent of the number of pixels. */
export function itemPixels(icon: string): Paths {
  const cached = cache.get(icon);
  if (cached) return cached;
  const [sprite, palette, stamp] = icon.split(".");
  // A mistyped art key must not make the entire inventory inaccessible.
  if (!Object.hasOwn(sprites, sprite) || !Object.hasOwn(ramps, palette) ||
      (stamp && !Object.hasOwn(stamps, stamp))) return itemPixels("bag.black");
  const [a, b, c, d] = ramps[palette];
  const colours: Record<string, string> = { ...material, a, b, c, d };
  const grid = Array.from({ length: 16 }, () => Array<string>(16).fill(""));
  const rows = sprites[sprite].split("/");
  const left = Math.floor((16 - Math.max(...rows.map(row => row.length))) / 2);
  const top = Math.floor((16 - rows.length) / 2);
  rows.forEach((row, y) => [...row].forEach((pixel, x) => {
    if (pixel !== ".") grid[top + y][left + x] = colours[pixel];
  }));
  if (stamp) {
    const label = stamps[stamp].split("/");
    const x0 = Math.floor((16 - label[0].length) / 2) + (sprite === "book" ? 2 : 0);
    const labelY: Record<string, number> = { book: 6, card: 8, crystal: 8 };
    const y0 = (labelY[sprite] ?? 10) - Math.floor(label.length / 2);
    label.forEach((row, y) => [...row].forEach((pixel, x) => {
      grid[y0 + y][x0 + x] = pixel === "#" ? material.w : d;
    }));
  }
  const paths = new Map<string, string>();
  grid.forEach((row, y) => row.forEach((pixel, x) => {
    const outline = row[x - 1] || row[x + 1] || grid[y - 1]?.[x] || grid[y + 1]?.[x];
    if (!pixel && !outline) return;
    const fill = pixel || "#100e1d";
    paths.set(fill, (paths.get(fill) ?? "") + `M${x} ${y}h1v1h-1z`);
  }));
  const result = Array.from(paths, ([fill, d]) => ({ fill, d }));
  cache.set(icon, result);
  return result;
}
