#if VERIFY
using System;
using System.IO;
using System.Web.Script.Serialization;

// Pure contract tests. The VERIFY host rejects every real OS-output and
// remote service request before any system or network call is made.
internal static class HostChecks
{
    static int checks;
    static void Expect(bool ok)
    {
        if (!ok) throw new InvalidDataException("Host check " + (checks+1));
        checks++;
    }
    static string Response(string content)
    {
        return new JavaScriptSerializer().Serialize(new { choices = new [] { new {message = new {content=content}} } });
    }
    internal static void Check()
    {
        System.Windows.Forms.TextBox box;
        using(var prompt=DeskTouch.SessionPrompt(out box)){
            Expect(!prompt.Visible&&box.UseSystemPasswordChar&&box.Text.Length==0);
            var confirm=(System.Windows.Forms.Button)prompt.AcceptButton;
            Expect(!confirm.Enabled);
            box.Text="sample-only";
            Expect(confirm.Enabled&&prompt.CancelButton!=null);
            box.Clear();
            Expect(!confirm.Enabled);
        }
        Expect(!DeskTouch.PlainToken("a b")&&!DeskTouch.PlainToken("header\r\n")&&!DeskTouch.PlainToken(new String('x',513)));
        int limits;
        var js=new JavaScriptSerializer();
        var choices=new []{new {key="f",dx=43,dy=15,score=52},new {key="g",dx=-57,dy=8,score=42}};
        var sample=js.Serialize(new {keys=choices,direction=new[]{-10,32},finger=1,prefix="go",jpeg=""});
        var ok=DeskTouch.SpotContent(sample,out limits);
        Expect(ok is string&&limits==2);
        Expect(!((string)ok).Contains("jpeg"));
        Expect(DeskTouch.SpotContent(sample.Replace("\"g\"","\"j\""),out limits)==null);
        Expect(DeskTouch.SpotContent(sample.Replace("\"g\"","\"f\""),out limits)==null);
        Expect(DeskTouch.SpotContent(sample.Replace("\"g\"","\"Enter\""),out limits)==null);
        Expect(DeskTouch.SpotContent(sample.Replace("43","156"),out limits)==null);
        Expect(DeskTouch.SpotContent(sample.Replace("43","43.0"),out limits)==null);
        Expect(DeskTouch.SpotContent(sample.Replace("-10","-101"),out limits)==null);
        Expect(DeskTouch.SpotContent(sample.Replace("\"go\"","\"go5\""),out limits)==null);
        Expect(DeskTouch.SpotContent(sample.Replace("\"go\"","\"go\",\"extra\":\"input\""),out limits)==null);
        Expect(DeskTouch.SpotContent(sample.Replace("\"\"","\"https://example.invalid\""),out limits)==null);
        Expect(!DeskTouch.SpotImage("data:image/jpeg;base64,AAAA"));
        using(var bitmap=new System.Drawing.Bitmap(224,224))
        using(var bytes=new MemoryStream()){
            bitmap.Save(bytes,System.Drawing.Imaging.ImageFormat.Jpeg);
            var img="data:image/jpeg;base64,"+Convert.ToBase64String(bytes.ToArray());
            Expect(DeskTouch.SpotImage(img));
            var packet=sample.Replace("\"\"","\""+img+"\"");
            var result=DeskTouch.SpotContent(packet,out limits);
            Expect(result is object[]&&((object[])result).Length==2&&limits==2);
            Expect(js.Serialize(result).Contains(img));
            Expect(!DeskTouch.SpotImage(img+"AA=="));
            var broken=bytes.ToArray();broken[3]=225;
            Expect(!DeskTouch.SpotImage("data:image/jpeg;base64,"+Convert.ToBase64String(broken)));
        }
        using(var bitmap=new System.Drawing.Bitmap(225,224))
        using(var bytes=new MemoryStream()){
            bitmap.Save(bytes,System.Drawing.Imaging.ImageFormat.Jpeg);
            Expect(!DeskTouch.SpotImage("data:image/jpeg;base64,"+Convert.ToBase64String(bytes.ToArray())));
        }
        Expect(DeskTouch.AllowedWords(new[]{"hellp","hello"},"we say"));
        Expect(!DeskTouch.AllowedWords(new[]{"no","hello"},""));
        Expect(!DeskTouch.AllowedWords(new[]{"word","word"},""));
        Expect(!DeskTouch.AllowedWords(new[]{"word","world"},"more than two"));
        Expect(!DeskTouch.AllowedWords(new[]{"word","world"},"abc\n"));
        Expect(!DeskTouch.AllowedWords(new[]{"word","word@host.com"},""));
        Expect(DeskTouch.ReadIndex(Response("{\"index\":1}"),2)==1);
        Expect(DeskTouch.ReadIndex(Response("{\"index\":3}"),2)==-1);
        Expect(DeskTouch.ReadIndex(Response("{\"index\":0,\"text\":\"ok\"}"),2)==-1);
        Expect(DeskTouch.ReadIndex(Response("{\"index\":\"1\"}"),2)==-1);
        Expect(DeskTouch.ReadIndex(Response("{\"index\":1.1}"),2)==-1);
        Expect(DeskTouch.ReadIndex("{}",3)==-1 && DeskTouch.ReadIndex("",0)==-1);
        int code,life;
        Expect(DeskTouch.ParseLetter("output:key:97:211","raw",out code,out life)&&code==97&&life==211);
        Expect(!DeskTouch.ParseLetter("output:key:97:0","raw",out code,out life));
        Expect(!DeskTouch.ParseLetter("output:key:97:301","ime",out code,out life));
        Expect(!DeskTouch.ParseLetter("output:key:65:100","ime",out code,out life));
        Expect(!DeskTouch.ParseLetter("output:key:13:100","raw",out code,out life));
        Expect(!DeskTouch.ParseLetter("output:key:97:12:34","raw",out code,out life));
        for (int i=-1;i<270;i++)
        {
            Expect(DeskTouch.CanEmit("raw",i)==(i>=32&&i<=126));
            Expect(DeskTouch.CanEmit("ime",i)==(i==32||i>=97&&i<=122||i>=48&&i<=57));
            Expect(!DeskTouch.CanEmit("other",i));
        }
        Expect(ImeScores.Prompts.Length==48);
        int size=0;var pairs=new System.Collections.Generic.List<ImeScores.Pair>();
        foreach(string p in ImeScores.Prompts){
            size+=p.Length;
            var score=ImeScores.Compare(p,p,5000,1);
            Expect(score.Errors()==0&&score.n==p.Length&&score.manual==1);
            pairs.Add(new ImeScores.Pair{line=pairs.Count,session=pairs.Count<24?1:2,paper=score,physical=score});
        }
        Expect(size==1235);
        Expect(ImeScores.Summary(pairs).Contains("达到初评门槛"));
        Expect(ImeScores.Compare("我们学写字","我们要写字",5000,0).wrong==1);
        Expect(ImeScores.Compare("我们字","我们要写字",5000,0).missing==2);
        Expect(ImeScores.Compare("我们要写文字","我们要写字",5000,0).extra==1);
        Expect(ImeScores.Compare("🌧","雨",5000,0).wrong==1);
        pairs.Add(pairs[1]);pairs.Add(null);
        Expect(ImeScores.Clean(pairs).Count==48);
        ImeTrial.CheckView(AppDomain.CurrentDomain.BaseDirectory);
        File.AppendAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"verification.txt"),
            "native contracts passed " + checks + Environment.NewLine);
    }
}
#endif
