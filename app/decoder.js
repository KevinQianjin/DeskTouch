/* DeskTouch 2.0 · P0 Probabilistic Statistical Keyboard Decoder & P3 Online Spatial Adaptation.
   Combines an anisotropic 2D Gaussian spatial model (aligned with the camera parallax axis)
   with an offline English + Mandarin Pinyin Trie and Beam Search decoder. Zero network calls. */
(function(root,make){
  const api=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DeskDecoder=api;
})(globalThis,function(){
  'use strict';
  const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));

  // Standard ANSI staggered QWERTY letter coordinates (matching key-engine.js).
  const LETTER_POS={};
  [
    ['qwertyuiop',1.5,-1],
    ['asdfghjkl',1.75,0],
    ['zxcvbnm',2.25,1]
  ].forEach(([str,x0,y])=>{
    for(let i=0;i<str.length;i++)LETTER_POS[str[i]]={x:x0+i+0.5,y};
  });

  // High-frequency English lexicon (ordered roughly by frequency rank for log-prior weighting)
  // covering everyday conversation, office, coding, and DeskTouch test phrases.
  const EN_WORDS=(
    'the be to of and a in that have i it for not on with he as you do at this but his by from they we say her she or an will my one all would there their what so up out if about who get which go me '
    +'when make can like time no just him know take people into year your good some could them see other than then now look only come its over think also back after use two how our work first well way even new want because any these give day most us '
    +'is are was were been being am has had did does doing done should may might must shall need feel become leave put mean keep let begin seem help talk turn start show hear play run move live believe hold bring happen write provide sit stand lose pay meet include continue set learn change lead understand watch follow stop create speak read allow add spend grow open walk win offer remember love consider appear buy wait serve die send expect build stay fall cut reach kill remain '
    +'hello world desk touch key keys keyboard type typing text test testing good great nice cool fine okay ok yes yeah sure thanks thank please sorry welcome morning afternoon evening night today tomorrow yesterday week month year hour minute second '
    +'home house room door window table chair light food water coffee tea book paper pen hand hands finger fingers thumb left right center middle top bottom front back side line word words letter letters space enter shift delete undo redo copy paste save load file files folder '
    +'code coding program software app system computer laptop screen camera video audio sound mic microphone voice click mouse cursor button menu option settings mode view preview zoom scale speed fast slow quick steady smooth accurate accuracy error errors fix fixed bug update version model data log logs '
    +'man woman child boy girl friend family team group company school work job life world country city place point case part thing things fact idea question answer problem issue reason result plan goal step steps level rate score check try test '
    +'big small large little long short high low old young early late hard easy simple clear real true false full empty free open close dark bright warm cold hot fast slow strong weak better best worse worst more less many much few several every each both either neither '
    +'here there where why how much very really quite almost already always never often sometimes usually maybe perhaps still again soon together away around through between under above before during while since until though although however therefore instead '
    +'one two three four five six seven eight nine ten zero hundred thousand million first second third next last same different own public private local global online offline '
    +'able active actual add address admin adult after again age agency agent agree ahead air all allow almost alone along already also although always among amount analysis and animal another answer any anyone anything appear apply approach area argue arm around arrive art article artist as ask assume at attack attention attorney audience author authority available avoid away '
    +'baby back bad bag ball bank bar base beat beautiful because become bed before begin behavior behind believe benefit best better between beyond big bill billion bit black blood blue board body book born both box boy break bring brother budget build building business but buy by '
    +'call camera campaign can cancer candidate capital car card care career carry case catch cause cell center central century certain certainly chair challenge chance change character charge check child choice choose church citizen city civil claim class clear clearly close coach cold collection college color come commercial common community company compare computer concern condition conference Congress consider consumer contain continue control cost could country couple course court cover create crime cultural culture cup current customer cut '
    +'dark data daughter day dead deal death debate decade decide decision deep defense degree Democrat democratic describe design despite detail determine develop development die difference different difficult dinner direction director discover discuss discussion disease do doctor dog door down draw dream drive drop drug during '
    +'each early east easy eat economic economy edge education effect effort eight either election else employee end energy enjoy enough enter entire environment environmental especially establish even evening event ever every everybody everyone everything evidence exactly example executive exist expect experience expert explain eye '
    +'face fact factor fail fall family far fast father fear federal feel feeling few field fight figure fill film final finally financial find fine finger finish fire firm first fish five floor fly focus follow food foot for force foreign forget form former forward four free friend from front full fund future '
    +'game garden gas general generation get girl give glass go goal good government great green ground group grow growth guess gun guy '
    +'hair half hand hang happen happy hard have he head health hear heart heat heavy help her here herself high him himself his history hit hold home hope hospital hot hotel hour house how however huge human hundred husband '
    +'idea identify if image imagine impact important improve in include including increase indeed indicate individual industry information inside instead institution interest interesting international interview into investment involve issue it item its itself '
    +'job join just keep key kid kill kind kitchen know knowledge land language large last late later laugh law lawyer lay lead leader learn least leave left leg legal less let letter level lie life light like likely line list listen little live local long look lose loss lot love low '
    +'machine magazine main maintain major majority make man manage management manager many market marriage material matter may maybe me mean measure media medical meet meeting member memory mention message method middle might military million mind minute miss mission model modern moment money month more morning most mother mouth move movement movie much music must my myself '
    +'name nation national natural nature near nearly necessary need network never new news newspaper next nice night no none nor north not note nothing notice now number occur of off offer office officer official often oh oil ok old on once one only onto open operation opportunity option or order organization other others our out outside over own owner '
    +'page pain painting paper parent part participant particular particularly partner party pass past patient pattern pay peace people per perform performance perhaps period person personal phone physical pick picture piece place plan plant play player pm point police policy political politics poor popular population position positive possible power practice prepare present president pressure pretty prevent price private probably problem process produce product production professional professor program project property protect prove provide public pull purpose push put '
    +'quality question quickly quite race radio raise range rate rather reach read ready real reality realize really reason receive recent recently recognize record red reduce reflect region relate relationship religious remain remember remove report represent Republican require research resource respond response responsibility rest result return reveal rich right rise risk road rock role room rule run '
    +'safe same save say scene school science scientist score sea season seat second section security see seek seem sell send senior sense series serious serve service set seven several sex sexual shake share she shoot short shot should shoulder show side sign significant similar simple simply since sing single sister sit site situation six size skill skin small smile so social society soldier some somebody someone something sometimes son song soon sort sound source south southern space speak special specific speech spend sport spring staff stage stand standard star start state statement station stay step still stock stop store story strategy street strong structure student study stuff style subject success successful such suddenly suffer suggest summer support sure surface system '
    +'table take talk task tax teach teacher team technology television tell ten tend term test than thank that the their them themselves then theory there these they thing think third this those though thought thousand threat three through throughout throw thus time to today together tonight too top total tough toward town trade traditional training travel treat treatment tree trial trip trouble true truth try turn tv two type '
    +'under understand unit until up upon us use usually value various very victim view violence visit voice vote wait walk wall want war watch water way we weapon wear week weight well west western what whatever when where whether which while white who whole whom whose why wide wife will win wind window wish with within without woman wonder word work worker world worry would write writer wrong yard yeah year yes yet you young your yourself '
    +'python javascript typescript node react github git linux windows macos docker cuda gpu cpu neural network model train training test debug build deploy server client api json html css web sync async filter smooth speed latency'
  ).split(/\s+/).filter(Boolean);

  // Complete standard Mandarin Pinyin syllables (for Pinyin input spatial decoding).
  const PINYIN=(
    'a ai an ang ao ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu '
    +'ca cai can cang cao ce cen ceng cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo ci cong cou cu cuan cui cun cuo '
    +'da dai dan dang dao de dei den deng di dia dian diao die ding diu dong dou du duan dui dun duo '
    +'e ei en eng er fa fan fang fei fen feng fo fou fu '
    +'ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo '
    +'ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo '
    +'ji jia jian jiang jiao jie jin jing jiong jiu ju juan jue jun '
    +'ka kai kan kang kao ke ken keng kong kou ku kua kuai kuan kuang kui kun kuo '
    +'la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lue lun luo lv '
    +'ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu '
    +'na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nue nuo nv '
    +'o ou pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu '
    +'qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun '
    +'ran rang rao re ren reng ri rong rou ru ruan rui run ruo '
    +'sa sai san sang sao se sen seng sha shai shan shang shao she shei shen sheng shi shou shu shua shuai shuan shuang shui shun shuo si song sou su suan sui sun suo '
    +'ta tai tan tang tao te teng ti tian tiao tie ting tong tou tu tuan tui tun tuo '
    +'wa wai wan wang wei wen weng wo wu '
    +'xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun '
    +'ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun '
    +'za zai zan zang zao ze zei zen zeng zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo zi zong zou zu zuan zui zun zuo'
  ).split(/\s+/).filter(Boolean);

  function buildTrie(){
    const root={ch:{},logP:-Infinity,maxLogP:-Infinity,word:null};
    const insert=(word,logP)=>{
      let node=root;
      if(logP>node.maxLogP)node.maxLogP=logP;
      for(let i=0;i<word.length;i++){
        const c=word[i];
        node=node.ch[c]||(node.ch[c]={ch:{},logP:-Infinity,maxLogP:-Infinity,word:null});
        if(logP>node.maxLogP)node.maxLogP=logP;
      }
      if(logP>node.logP){node.logP=logP;node.word=word;}
    };
    const seen=new Set();
    EN_WORDS.forEach((w,idx)=>{
      const lw=w.toLowerCase();
      if(!/^[a-z]+$/.test(lw)||seen.has(lw))return;
      seen.add(lw);
      // Zipfian log-prior: top words ~ -0.4, tail words ~ -4.5
      const logP=-0.35-0.58*Math.log(1+idx/14);
      insert(lw,logP);
    });
    PINYIN.forEach(s=>{
      if(!seen.has(s))insert(s,-2.9);
    });
    return root;
  }

  const TRIE=buildTrie();

  // Compute anisotropic 2D Gaussian log-likelihoods for a single tap (x, y) against all 26 letters.
  // Along the camera parallax axis (pose.cx - pt.x, pose.cy - pt.y), variance is wider because
  // fingertip height uncertainty projects along that exact ray.
  function spatialCandidates(pt,pose=null,offsets={},adapt={}){
    if(!pt||!Number.isFinite(pt.x)||!Number.isFinite(pt.y))return [];
    const w=pose?.weight||0;
    let ux=0,uy=1;
    if(w>0.1&&Number.isFinite(pose.cx)&&Number.isFinite(pose.cy)){
      const rx=pose.cx-pt.x,ry=pose.cy-pt.y,rn=Math.hypot(rx,ry);
      if(rn>1e-3){ux=rx/rn;uy=ry/rn;}
    }
    const sigPar=0.42+0.16*w,sigPerp=0.36;
    const invPar2=1/(sigPar*sigPar),invPerp2=1/(sigPerp*sigPerp);
    const out=[];
    for(const [id,k] of Object.entries(LETTER_POS)){
      const off=offsets[id],ad=adapt[id];
      const cx=k.x+(off?.x||0)+(ad?.x||0);
      const cy=k.y+(off?.y||0)+(ad?.y||0);
      const dx=pt.x-cx,dy=pt.y-cy;
      const dist=Math.hypot(dx,dy);
      if(dist>1.55)continue;
      const ePar=dx*ux+dy*uy;
      const ePerp=-dx*uy+dy*ux;
      const ll=-0.5*(ePar*ePar*invPar2+ePerp*ePerp*invPerp2);
      out.push({id,ll,dist});
    }
    out.sort((a,b)=>b.ll-a.ll);
    return out.slice(0,5);
  }

  // Beam-search decode a sequence of taps into the top candidate words.
  // Returns { raw, best, changed, suggestions, candidates }.
  function decodeWord(taps,offsets={},adapt={},opts={}){
    const raw=taps.map(t=>t.rawId||'').join('');
    if(!taps.length||taps.length>18||!/^[a-z]+$/.test(raw)){
      return {raw,best:raw,changed:false,suggestions:[]};
    }
    const beamWidth=opts.beamWidth||14;
    const lmWeight=opts.lmWeight??0.48;
    const perTap=taps.map(t=>spatialCandidates(t.pt,t.pose,offsets,adapt));
    if(perTap.some(c=>!c.length))return {raw,best:raw,changed:false,suggestions:[]};

    let beams=[{node:TRIE,spatial:0,maxDist:0,sumDist:0,word:''}];
    for(let i=0;i<taps.length;i++){
      const cands=perTap[i];
      const next=[];
      for(const b of beams){
        for(const c of cands){
          if(c.dist>1.32)continue;
          const child=b.node.ch[c.id];
          if(!child)continue;
          next.push({
            node:child,
            spatial:b.spatial+c.ll,
            maxDist:Math.max(b.maxDist,c.dist),
            sumDist:b.sumDist+c.dist,
            word:b.word+c.id
          });
        }
      }
      if(!next.length)break;
      next.sort((a,b)=>(b.spatial+lmWeight*b.node.maxLogP)-(a.spatial+lmWeight*a.node.maxLogP));
      beams=next.slice(0,beamWidth);
    }

    // Score raw string as baseline (checking whether raw is itself a known word)
    let rawNode=TRIE,rawInDict=true,rawSpatial=0;
    for(let i=0;i<taps.length;i++){
      const c=raw[i];
      rawNode=rawNode?.ch[c]||null;
      if(!rawNode)rawInDict=false;
      const found=perTap[i].find(x=>x.id===c);
      rawSpatial+=found?found.ll:-6.0;
    }
    const rawTotal=rawSpatial+lmWeight*(rawInDict&&Number.isFinite(rawNode.logP)?rawNode.logP:-5.8);

    const finished=beams
      .filter(b=>b.word.length===taps.length&&b.node.word)
      .map(b=>({
        word:b.word,
        spatial:b.spatial,
        lm:b.node.logP,
        total:b.spatial+lmWeight*b.node.logP,
        maxDist:b.maxDist,
        avgDist:b.sumDist/taps.length
      }))
      .sort((a,b)=>b.total-a.total);

    const top=finished[0];
    const suggestions=finished.filter(c=>c.word!==raw).slice(0,3).map(c=>c.word);
    if(!top||top.word===raw){
      return {raw,best:raw,changed:false,suggestions};
    }
    // Auto-correct only if the word is geometrically plausible and clearly beats raw.
    const margin=top.total-rawTotal;
    const allow=top.maxDist<=1.22&&top.avgDist<=0.78&&(margin>0.42||(!rawInDict&&margin>-0.15));
    return {
      raw,
      best:allow?top.word:raw,
      changed:allow&&top.word!==raw,
      suggestions:allow?[raw,...finished.slice(1,3).map(c=>c.word)]:suggestions,
      score:top.total,
      rawScore:rawTotal
    };
  }

  // P3: Silent Online Spatial Adaptation.
  // Gently shifts each key's Gaussian mean toward the user's confirmed tap centroids
  // whenever a word is accepted without immediate correction.
  class AdaptiveSpatial{
    constructor(initial={}){
      this.map={};
      this.import(initial);
    }
    import(data){
      this.map={};
      if(!data||typeof data!=='object')return;
      for(const [k,v] of Object.entries(data)){
        if(!LETTER_POS[k]||!v||![v.x,v.y,v.n].every(Number.isFinite))continue;
        this.map[k]={x:clamp(v.x,-.40,.40),y:clamp(v.y,-.40,.40),n:clamp(Math.round(v.n),1,500)};
      }
    }
    export(){
      const out={};
      for(const [k,v] of Object.entries(this.map)){
        out[k]={x:+v.x.toFixed(4),y:+v.y.toFixed(4),n:v.n};
      }
      return out;
    }
    reset(){this.map={};}
    learnWord(word,taps){
      if(!word||!taps||word.length!==taps.length)return 0;
      const lw=word.toLowerCase();
      let updated=0;
      for(let i=0;i<lw.length;i++){
        const ch=lw[i],k=LETTER_POS[ch],pt=taps[i]?.pt;
        if(!k||!pt||!Number.isFinite(pt.x)||!Number.isFinite(pt.y))continue;
        const dx=pt.x-k.x,dy=pt.y-k.y;
        if(Math.hypot(dx,dy)>0.65)continue;
        const cur=this.map[ch]||{x:0,y:0,n:0};
        const alpha=cur.n<10?0.065:0.038;
        this.map[ch]={
          x:clamp(cur.x*(1-alpha)+dx*alpha,-.40,.40),
          y:clamp(cur.y*(1-alpha)+dy*alpha,-.40,.40),
          n:Math.min(500,cur.n+1)
        };
        updated++;
      }
      return updated;
    }
  }

  return {PINYIN,LETTER_POS,spatialCandidates,decodeWord,AdaptiveSpatial};
});
