// Separate foreground window for committed Hanzi. No clipboard access,
// camera, microphone, remote services, system-wide input hooks or key logs.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal static class ImeScores {
    internal static readonly string[] Prompts=@"清晨第一班公共汽车开过路口的时候街边的早餐店刚刚开门
下午我们约好在图书馆门前见面再一起走到河边看日落
我把昨天收到的几份文件按照日期排好放进蓝色的抽屉
厨房的窗台上摆着一小盆刚刚长出嫩叶的薄荷和两只水杯
雨停以后路面还有些湿骑自行车经过弯道的时候请慢一点
从学校东门走到附近的地铁站大约需要十五分钟的时间
周末我们准备把客厅的桌子挪到靠窗的地方再铺一层地毯
如果你明天上午有空请帮我确认一下会议室的预约时间
傍晚广场上的灯一盏接一盏亮起来孩子们还在草地上奔跑
去超市之前我先看了看冰箱里还剩下多少牛奶鸡蛋和水果
新开的书店在电影院旁边里面有一整面墙的旅行摄影作品
老师把小组讨论的结果写在黑板上让大家补充自己的看法
火车开出车站不久就能从左边的车窗看到远处连绵的山峰
今天早上我在办公室楼下碰到了一个很久没有见面的朋友
桌子右边有一本黑色封面的笔记本请把它放进我的背包里
天气预报说明天下午可能会下雨出门的时候别忘记带一把伞
搬进新家的第一天我们一起动手把所有的书都摆到了架子上
这条小路一直通向村口的小桥桥的另一边是一片金色的稻田
我想订一张星期五晚上回家的车票最好能选一个靠窗的位置
上课前请先把手机调成静音然后检查一下自己的电脑电量
附近的咖啡店最近换了菜单我打算尝一尝他们新做的蛋糕
车站的广播提醒旅客保管好随身物品并且留意列车到达时间
开会结束以后我会把修改过的报告交给负责整理资料的同事
每次整理照片的时候我都会想起那年夏天我们在海边的日子
本次活动将在下周三下午举行具体的地点稍后会发给大家
我习惯在睡觉之前把第二天需要带的东西放在门口的柜子上
那家小餐馆虽然只有几张桌子但是每天中午都有很多人在等位
图书馆二楼靠近楼梯的地方放着几张供读者使用的长桌子
午饭过后我们沿着树荫下的人行道慢慢走回了学校的实验室
门口传来一阵轻轻的敲门声原来是邻居送来了刚摘下的橙子
电影开场还有半个小时我们可以先在附近找个地方坐一会儿
我已经把相机和备用电池放在包里现在只差一张新的存储卡
这个月最后一个周末我们打算坐船去对岸看看新建的博物馆
早上起床后我拉开窗帘发现对面屋顶上已经积了一层薄薄的雪
小区门口的花店今天进了许多鲜花我挑了一束白色的百合
从这张地图上可以看出河流穿过城市中心之后向东流入大海
为了赶上明天早上的航班我们决定今晚先住在机场附近的酒店
请把这次试验的观察结果记下来等所有小组完成以后再一起比较
放学回家的路上我顺便去邮局取了上个星期从外地寄来的包裹
那辆黄色的自行车停在公园入口左侧的一棵大树下面
夜里风有点大我起身把阳台上的几盆花搬到了客厅的角落里
如果打印出来的纸张边缘有些模糊可以先检查一下纸张的位置
午后的阳光透过树叶落在长椅上远处偶尔传来几声清脆的鸟叫
我把地址和联系电话抄在一张小纸条上夹进了随身携带的日记本
下一次讨论之前大家可以先把想到的问题和建议放在一起整理
从这栋楼的最高一层往下看能看到整个操场和校门旁边的花园
晚餐以后我花了一点时间把衣柜里的冬季外套整理好收了起来
这本书的最后一章介绍了作者年轻时在不同城市生活的经历".Replace("\r","").Split('\n');
    internal sealed class Score {
        public int wrong,missing,extra,n,ms,manual;
        public int Errors(){return wrong+missing+extra;}
    }
    internal sealed class Pair {
        public int line;
        public long session;
        public Score paper,physical;
    }
    static string[] Units(string text) {
        var rows=new List<string>();
        var it=StringInfo.GetTextElementEnumerator(text);
        while(it.MoveNext())rows.Add(it.GetTextElement());
        return rows.ToArray();
    }
    internal static Score Compare(string entered,string prompt,int ms,int manual) {
        var a=Units(entered); var t=Units(prompt);
        int m=a.Length,n=t.Length;
        int[,] d=new int[m+1,n+1];
        for(int i=0;i<=m;i++)d[i,0]=i;
        for(int j=0;j<=n;j++)d[0,j]=j;
        for(int i=1;i<=m;i++)for(int j=1;j<=n;j++)
            d[i,j]=Math.Min(Math.Min(d[i-1,j]+1,d[i,j-1]+1),d[i-1,j-1]+(a[i-1]==t[j-1]?0:1));
        var s=new Score{n=n,ms=ms,manual=manual};
        while(m>0||n>0) {
            if(m>0&&n>0&&a[m-1]==t[n-1]){m--;n--;continue;}
            if(m>0&&n>0&&d[m,n]==d[m-1,n-1]+1){s.wrong++;m--;n--;}
            else if(n>0&&d[m,n]==d[m,n-1]+1){s.missing++;n--;}
            else {s.extra++;m--;}
        }
        return s;
    }
    static bool Valid(Score s,int n) {
        return s!=null&&s.n==n&&s.ms>=500&&s.ms<=7200000&&s.manual>=0&&s.manual<=10000&&
          s.wrong>=0&&s.wrong<=n&&s.missing>=0&&s.missing<=n-s.wrong&&s.extra>=0&&s.extra<=200;
    }
    internal static List<Pair> Clean(IEnumerable<Pair> rows) {
        var results=new List<Pair>();
        var lines=new HashSet<int>();
        foreach(var p in rows??new Pair[0]){
            if(p==null||p.session<=0||p.line<0||p.line>=Prompts.Length)continue;
            int n=Prompts[p.line].Length;
            if(Valid(p.physical,n)&&Valid(p.paper,n)&&lines.Add(p.line))results.Add(p);
        }
        return results;
    }
    internal static double Rate(Score s){return 100.0*s.Errors()/s.n;}
    internal static double Speed(Score s){return 60000.0*(s.n-s.missing-s.wrong)/Math.Max(1,s.ms);}
    static Score Total(IEnumerable<Score> items) {
        var result=new Score();
        foreach(var r in items) {
            result.n+=r.n;result.ms+=r.ms;result.manual+=r.manual;
            result.wrong+=r.wrong;result.missing+=r.missing;result.extra+=r.extra;
        }
        return result;
    }
    internal static string Summary(IEnumerable<Pair> source){
        var rows=Clean(source);
        if(rows.Count==0)return "同一段用两种方式各打一次。每段只计第一对完整成绩。";
        var a=Total(rows.Select(r=>r.paper)); var b=Total(rows.Select(r=>r.physical));
        int sessions=rows.Select(r=>r.session).Distinct().Count();
        string label=String.Format("配对 {0} 字 · {1} 个时段　纸面 {2:F2}%　实体 {3:F2}%　速度比 {4}",
            a.n,sessions,Rate(a),Rate(b),Speed(b)>0?(Speed(a)/Speed(b)).ToString("P0"):"—");
        if(rows.Count<5)return label+"\n累计五对后显示字错率差值的区间。";
        var random=new Random(4019);
        double[] gaps=new double[1000];
        for(int i=0;i<gaps.Length;i++){
            int delta=0,total=0;
            for(int j=0;j<rows.Count;j++){
                var row=rows[random.Next(rows.Count)];
                delta+=row.paper.Errors()-row.physical.Errors(); total+=row.paper.n;
            }
            gaps[i]=100.0*delta/total;
        }
        Array.Sort(gaps);
        string verdict=a.n<1000||sessions<2||Speed(b)<=0?"样本不足":
            gaps[974]<=1.0&&Speed(a)>=.90*Speed(b)?"达到初评门槛":"尚未证明达标";
        return label+String.Format("\n纸面减实体的 95% 区间　{0:F2} 至 {1:F2} 个百分点　{2}",gaps[24],gaps[974],verdict);
    }
}

internal sealed class ImeTrial : Form {
    readonly TextBox input=new TextBox();
    readonly Label stage=new Label(), target=new Label(), feedback=new Label(), total=new Label(), note=new Label();
    readonly Button swap=new Button(), submit=new Button(), next=new Button(), save=new Button();
    readonly TableLayoutPanel page=new TableLayoutPanel();
    readonly List<ImeScores.Pair> rows=new List<ImeScores.Pair>();
    readonly long session=DateTime.UtcNow.Ticks;
    readonly Stopwatch clock=new Stopwatch();
    ImeScores.Score paper,physical;
    int line,manual;
    bool onPaper,updating,dirty,broken,interrupted;
    readonly string path;
    static readonly Color light=Color.FromArgb(242,247,255),muted=Color.FromArgb(180,206,244),mint=Color.FromArgb(116,247,219);
    readonly Color bg=Color.FromArgb(9,24,53);
    readonly float scale;
    int Px(int n){return (int)Math.Round(scale*n);}
    Font FontAt(float n,FontStyle f){return new Font("Microsoft YaHei UI",n*scale,f,GraphicsUnit.Pixel);}
    void Add(Control c,int height){
        int row=page.RowCount;
        page.RowCount=row+1;
        page.RowStyles.Add(new RowStyle(SizeType.Absolute,Px(height)));
        page.Controls.Add(c,0,row);
        c.Dock=DockStyle.Fill;
        c.Margin=new Padding(0);
    }
    Label Caption(Label label,string value,int size,Color color,bool bold=false) {
        label.Text=value;label.ForeColor=color;label.TextAlign=ContentAlignment.MiddleLeft;
        label.Font=FontAt(size,bold?FontStyle.Bold:FontStyle.Regular);
        label.UseMnemonic=false;return label;
    }
    void Action(FlowLayoutPanel group,Button b,string label,EventHandler click,bool primary=false) {
        b.UseVisualStyleBackColor=false;b.Text=label;b.Font=FontAt(14,FontStyle.Bold);
        b.Width=Px(115);b.Height=Px(38);b.FlatStyle=FlatStyle.Flat;
        b.ForeColor=primary?bg:light;b.BackColor=primary?mint:Color.FromArgb(33,59,103);
        b.FlatAppearance.BorderSize=0;b.Click+=click;
        b.Margin=new Padding(0,Px(7),Px(9),0);group.Controls.Add(b);
    }
    internal ImeTrial(string scoreFile){
        path=scoreFile;
        Text="DeskTouch 4.1  ·  中文对照";
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleMode=AutoScaleMode.None;BackColor=bg;ForeColor=light;
        using(var g=CreateGraphics())scale=g.DpiX/96f;
        var bounds=Screen.FromControl(this).WorkingArea;
        ClientSize=new Size(Math.Min(Px(620),bounds.Width-42),Math.Min(Px(622),bounds.Height-60));
        MinimumSize=new Size(Math.Min(Px(583),bounds.Width-40),Math.Min(Px(484),bounds.Height-60));
        StartPosition=FormStartPosition.Manual;
        Location=new Point(bounds.Right-Width-14,bounds.Top+Math.Max(0,(bounds.Height-Height)/2));
        var scroll=new Panel{Dock=DockStyle.Fill,AutoScroll=true,Padding=new Padding(Px(23),Px(15),Px(21),Px(19))};
        Controls.Add(scroll);page.AutoSize=true;page.AutoSizeMode=AutoSizeMode.GrowAndShrink;
        page.Dock=DockStyle.Top;page.ColumnCount=1;page.RowCount=0;
        page.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        page.MinimumSize=new Size(Px(498),0);scroll.Controls.Add(page);
        Add(Caption(new Label(),"中文对照",26,light,true),44);
        Add(Caption(stage,"",16,mint,true),34);
        Add(Caption(target,"",21,light,true),86);
        Add(Caption(new Label(),"两轮使用相同的简体拼音输入法。首键开始计时，汉字上屏后点评分。不计拼音原键。",14,muted),50);
        input.Multiline=true;input.Font=FontAt(19,FontStyle.Regular);input.BackColor=Color.FromArgb(17,42,80);
        input.ForeColor=light;input.MaxLength=180;input.ShortcutsEnabled=false;input.BorderStyle=BorderStyle.FixedSingle;
        input.AccessibleName="中文对照输入区";input.TabIndex=0;input.WordWrap=true;
        input.KeyDown+=(s,e)=>{
            if(input.ReadOnly||!input.Focused||e.Alt||e.Control||e.KeyCode==Keys.Tab||e.KeyCode==Keys.ShiftKey||
               e.KeyCode==Keys.ControlKey||e.KeyCode==Keys.Menu||e.KeyCode>=Keys.F1&&e.KeyCode<=Keys.F24)return;
            if(e.KeyCode==Keys.Back||e.KeyCode==Keys.Delete)manual++;
            BeginTyping();
        };
        input.TextChanged+=(s,e)=>{if(!updating&&input.Focused&&!input.ReadOnly)BeginTyping();};
        Add(input,82);
        var group=new FlowLayoutPanel{WrapContents=false,FlowDirection=FlowDirection.LeftToRight};
        Action(group,submit,"结束并评分",(s,e)=>FinishSegment(),true);
        Action(group,swap,"换输入方式",(s,e)=>ChangeDevice());
        Action(group,next,"换一段",(s,e)=>Next());
        Action(group,save,"保存配对",(s,e)=>SaveScores());
        Add(group,58);
        Add(Caption(feedback,"",14,light),66);
        Add(Caption(total,"",14,muted),62);
        Add(Caption(note,"",14,mint),62);
        Add(Caption(new Label(),"此窗口只对照输入结果。保存时只写计数、题号、时段和时长，不保存输入文本。每次打开算一个时段。",13,muted),49);
        Deactivate+=(s,e)=>{if(clock.IsRunning)interrupted=true;};
        LoadScores();
        line=FirstAvailable(0);onPaper=line%2==0;
        NewSegment();
        Shown+=(s,e)=>input.Focus();
    }
#if VERIFY
    protected override bool ShowWithoutActivation {get {return true;}}
    internal static void CheckView(string folder) {
        string file=Path.Combine(folder,"ime-scores-test.json");
        using(var form=new ImeTrial(file)){
            form.ShowInTaskbar=false;form.Opacity=0;form.Location=new Point(-24000,-24000);
            form.Show();form.PerformLayout();form.page.PerformLayout();
            if(!form.input.IsHandleCreated||!form.input.Visible||form.input.Width<form.Px(445)||form.input.Height<form.Px(63))
                throw new InvalidDataException("IME controls were not laid out");
            var a=ImeScores.Compare(ImeScores.Prompts[0],ImeScores.Prompts[0],9000,1);
            var b=ImeScores.Compare("抽"+ImeScores.Prompts[0].Substring(1),ImeScores.Prompts[0],10000,0);
            form.paper=b;form.physical=a;
            for(int i=0;i<10;i++){
                var s=ImeScores.Compare(ImeScores.Prompts[i],ImeScores.Prompts[i],8400,2);
                form.rows.Add(new ImeScores.Pair{line=i,session=10,paper=i==0?b:s,physical=i==0?a:s});
            }
            form.RefreshScores();form.dirty=true;form.SaveScores();
            if(form.broken||form.dirty||!File.Exists(file)||File.ReadAllText(file).Contains(ImeScores.Prompts[0]))
                throw new InvalidDataException("IME scoring must only save counts");
            if(form.page.RowCount!=10||form.total.Text.Length<10)throw new InvalidDataException("IME layout");
            using(var image=new Bitmap(form.Width,form.Height)) {
                form.DrawToBitmap(image,new Rectangle(0,0,image.Width,image.Height));
                using(var reduced=new Bitmap(image,620,(int)(620.0*image.Height/image.Width)))
                    reduced.Save(Path.Combine(folder,"ime-view.png"),System.Drawing.Imaging.ImageFormat.Png);
            }
            form.Close();
        }
        using(var reopened=new ImeTrial(file)){
            if(reopened.rows.Count!=10||reopened.line!=10||reopened.input.TextLength!=0)
                throw new InvalidDataException("IME reload");
        }
    }
#endif
    void LoadScores(){
        try{
            if(!File.Exists(path))return;
            if(new FileInfo(path).Length>262144)throw new InvalidDataException();
            var records=new JavaScriptSerializer().Deserialize<ImeScores.Pair[]>(File.ReadAllText(path,Encoding.UTF8));
            var clean=ImeScores.Clean(records);
            if(records==null||records.Length!=clean.Count)throw new InvalidDataException();
            rows.AddRange(clean);
        }catch(Exception){broken=true;}
    }
    void SaveScores(){
        if(broken||!dirty||clock.IsRunning)return;
        try {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            string content=new JavaScriptSerializer().Serialize(ImeScores.Clean(rows));
            var tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
            File.WriteAllText(tmp,content,new UTF8Encoding(false));
            if(File.Exists(path))File.Replace(tmp,path,null);else File.Move(tmp,path);
            dirty=false;save.Enabled=false;note.Text="配对计数已保存。关闭窗口不会保留输入内容。";
        }catch(Exception){note.Text="保存失败，当前窗口仍保留本次计数。";}
    }
    int FirstAvailable(int start){
        int count=ImeScores.Prompts.Length;
        for(int i=0;i<count;i++)if(!rows.Any(r=>r.line==(start+i)%count))return (start+i)%count;
        return start%count;
    }
    void Next(){
        if(clock.IsRunning)return;
        line=FirstAvailable(line+1);onPaper=line%2==0;physical=paper=null;NewSegment();
    }
    void ChangeDevice(){
        if(!clock.IsRunning)onPaper=!onPaper;
        NewSegment();
    }
    static string Description(string name,ImeScores.Score s){
        return s==null?name+"　尚未完成":String.Format("{0}　错 {1}　漏 {2}　多 {3}　{4:F1}%　每分 {5:F0} 字　删除 {6} 次",
            name,s.wrong,s.missing,s.extra,ImeScores.Rate(s),ImeScores.Speed(s),s.manual);
    }
    void RefreshScores(){
        feedback.Text=Description("纸面",paper)+"\n"+Description("实体",physical);
        total.Text=ImeScores.Summary(rows);save.Enabled=dirty&&!broken;
    }
    void NewSegment(){
        updating=true;input.ReadOnly=false;input.Clear();updating=false;
        clock.Reset();manual=0;interrupted=false;submit.Enabled=false;next.Enabled=true;
        swap.Text=onPaper?"切到实体":"切到纸面";
        stage.Text=String.Format("{0} / {1}　{2}　·　{3}",line+1,ImeScores.Prompts.Length,onPaper?"纸键盘":"实体键盘",
            rows.Any(r=>r.line==line)?"已配对，仅练习":"按原文输入");
        target.Text=ImeScores.Prompts[line];
        RefreshScores();
        note.Text=broken?"旧成绩读取失败，本次不会覆盖旧文件。":onPaper?
           "回主窗口，选择系统拼音并开始选框。三秒内点回上面的输入区，绑定后再敲纸键盘。":
           "先按 F8 停止纸面输出。点输入区，用实体键盘打出目标汉字。";
        input.Focus();
    }
    void BeginTyping(){
        if(clock.IsRunning)return;
        clock.Restart();submit.Enabled=true;next.Enabled=false;save.Enabled=false;swap.Text="本段重来";
        note.Text="正在计时。请完成选词后再评分。中途切换窗口，本轮只作练习。";
    }
    void FinishSegment(){
        if(!clock.IsRunning)return;
        clock.Stop();input.ReadOnly=true;submit.Enabled=false;next.Enabled=true;
        swap.Text=onPaper?"切到实体":"切到纸面";
        var result=ImeScores.Compare(input.Text,target.Text,(int)Math.Min(7200001,clock.ElapsedMilliseconds),manual);
        if(interrupted||result.ms<500||result.ms>7200000){
            note.Text="本段失焦或时长无效，未计入配对。切换两次可重试。";
            feedback.Text=Description("练习",result);save.Enabled=dirty&&!broken;return;
        }
        if(onPaper)paper=result;else physical=result;
        if(paper!=null&&physical!=null){
            if(!rows.Any(r=>r.line==line)){
                rows.Add(new ImeScores.Pair{line=line,session=session,paper=paper,physical=physical});
                dirty=true;
            }
            note.Text=broken?"本段已完成，因旧文件异常无法保存。":"本段已完成。请保存配对计数，再换下一段。";
        }else note.Text=onPaper?"先按 F8 停止纸面输出，再切到实体完成同一段。":"切到纸面，完成同一段的第二次试打。";
        RefreshScores();
    }
}
