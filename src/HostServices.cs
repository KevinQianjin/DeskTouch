using System;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.RegularExpressions;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Collections.Generic;

sealed partial class DeskTouch
{
    Process gpuProc;
    bool sending;
    CancellationTokenSource cloudTicket;
    const string FailedGpu="gpu:data:{\"kind\":\"gpu-failed\"}";

    void Notify(string text)
    {
        if(IsDisposed || Disposing || view.CoreWebView2==null || view.CoreWebView2.Source!=Entry)return;
        try { view.CoreWebView2.PostWebMessageAsString(text); } catch(InvalidOperationException) { }
    }
    void OnUi(Action action)
    {
        try { if(!IsDisposed && IsHandleCreated)BeginInvoke(action); } catch(InvalidOperationException) { }
    }

    bool HandleService(string m)
    {
        if(m=="gpu:stop"){StopGpuSidecar();return true;}
        if(m.StartsWith("gpu:start:")){StartGpuSidecar(m);return true;}
        if(m.StartsWith("gpu:frame:")){WriteFrame(m.Substring(10));return true;}
#if VERIFY
        if(m.StartsWith("output:")||m.StartsWith("cloud:")||m=="ime:open") return true;
#else
        if(m=="ime:open"){
            StopOutput(null);CancelCloud();
            try{
                // One dedicated practice window only after an explicit button
                // press. It never arms output, opens a camera or reads the API key.
                var info=new ProcessStartInfo(System.Windows.Forms.Application.ExecutablePath,"--ime-test"){
                    UseShellExecute=false,WindowStyle=ProcessWindowStyle.Normal
                };
                info.EnvironmentVariables.Remove("DEEPSEEK_API_KEY");
                using(Process child=Process.Start(info)){}
            }catch(Exception){Notify("ime:failed");}
            return true;
        }
#endif
        if(m.StartsWith("output:")){HandleOutput(m);return true;}
        if(m=="cloud:check"){KeyStatus();return true;}
        if(m=="cloud:key"){SetSessionKey();return true;}
        if(m=="cloud:clear"){CancelCloud();sessionKey=null;KeyStatus();return true;}
        if(m=="cloud:cancel"){CancelCloud();return true;}
        if(m.StartsWith("cloud:spot:")){ReviewLanding(m.Substring(11));return true;}
        if(m.StartsWith("cloud:rank:")){RankWord(m.Substring(11));return true;}
        return false;
    }
    void StopGpuSidecar()
    {
        Process p=gpuProc;gpuProc=null;sending=false;
        if(p==null)return;
        try { if(!p.HasExited)p.Kill(); } catch(Exception) { }
        try { p.Dispose(); } catch(Exception) { }
    }
    void StartGpuSidecar(string message)
    {
        StopGpuSidecar();
        try{
            Match option=Regex.Match(message,@"\Agpu:start:([0-9]{1,9}):(gpu|depth|d405|mesh|pressure)\z");
            if(!option.Success)throw new InvalidDataException();
            string basis=AppDomain.CurrentDomain.BaseDirectory;
            string script=Path.Combine(basis,"gpu-sidecar","rtm_depth_server.py");
            var parent=new DirectoryInfo(basis).Parent;
            // Reuse this project's known development environment only for a
            // build under its outputs tree. A relocated archive must use its
            // own interpreter or the operator's explicit environment variable.
            string projectPython=null;
            if(parent!=null&&parent.Parent!=null&&String.Equals(parent.Name,"outputs",StringComparison.OrdinalIgnoreCase)){
                var work=Path.Combine(parent.Parent.FullName,"work");
                if(Directory.Exists(Path.Combine(work,"desk300")))
                    projectPython=Path.Combine(work,"gpu-venv","Scripts","python.exe");
            }
            string[] choices={
                Environment.GetEnvironmentVariable("DESKTOUCH_GPU_PYTHON"),
                Path.Combine(basis,"gpu-venv","Scripts","python.exe"),
                projectPython
            };
            string py=choices.FirstOrDefault(p=>!String.IsNullOrEmpty(p)&&Path.IsPathRooted(p)&&File.Exists(p));
            if(py==null || !File.Exists(script)) throw new FileNotFoundException();
            var info=new ProcessStartInfo {
                FileName=Path.GetFullPath(py),WorkingDirectory=Path.GetDirectoryName(script),
                Arguments="-I -B -u \""+script+"\" --pipe --session "+option.Groups[1].Value+" --mode "+option.Groups[2].Value,
                UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,
                RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8
            };
            info.EnvironmentVariables.Remove("DEEPSEEK_API_KEY");
            info.EnvironmentVariables.Remove("HF_TOKEN");
            info.EnvironmentVariables["HF_HUB_OFFLINE"]="1";
            info.EnvironmentVariables["HF_HUB_DISABLE_TELEMETRY"]="1";
            if(option.Groups[2].Value=="pressure"&&projectPython!=null&&
               String.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("DESKTOUCH_PRESSURE_MODEL"))&&
               !File.Exists(Path.Combine(basis,"gpu-sidecar","models","pressurevision-448.onnx"))){
                var cache=Path.Combine(parent.Parent.FullName,"work","desk300","model-cache","pressurevision-448.onnx");
                if(File.Exists(cache))info.EnvironmentVariables["DESKTOUCH_PRESSURE_MODEL"]=cache;
            }
            var child=new Process {StartInfo=info,EnableRaisingEvents=true};
            gpuProc=child;
            child.OutputDataReceived+=(sender,args)=>{
                string data=args.Data;
                if(data==null||data.Length>65536||!data.StartsWith("{"))return;
                OnUi(()=>{if(gpuProc==child)Notify("gpu:data:"+data);});
            };
            child.ErrorDataReceived+=(sender,args)=>{}; // drain without persisting frames or paths
            child.Exited+=(sender,args)=>OnUi(()=>{
                if(gpuProc==child){StopGpuSidecar();Notify(FailedGpu);}
            });
            if(!child.Start())throw new IOException();
            child.BeginOutputReadLine();child.BeginErrorReadLine();
        }
        catch(Exception){StopGpuSidecar();Notify(FailedGpu);}
    }
    async void WriteFrame(string payload)
    {
        var p=gpuProc;
        if(sending||p==null||payload.Length>900000||!payload.StartsWith("{")||payload.IndexOfAny(new[]{'\n','\r'})>=0){
            Notify(FailedGpu);return;
        }
        sending=true;
        try{
            await p.StandardInput.WriteLineAsync(payload);
            await p.StandardInput.FlushAsync();
        }catch(Exception){
            if(p==gpuProc){StopGpuSidecar();Notify(FailedGpu);}
        }finally{if(p==gpuProc)sending=false;}
    }

    void CancelCloud()
    {
        var old=cloudTicket;cloudTicket=null;
        if(old!=null)old.Cancel();
    }
    internal static bool AllowedWords(string[] choices,string prefix)
    {
        return choices.Length>=2&&choices.Length<=4&&choices.Distinct().Count()==choices.Length&&
          choices.All(w=>Regex.IsMatch(w,@"\A[a-z]{3,22}\z"))&&Regex.IsMatch(prefix,@"\A(?:[a-z]{1,16}(?: [a-z]{1,16})?)?\z");
    }
    internal static int ReadIndex(string response,int count)
    {
        if(String.IsNullOrEmpty(response)||response.Length>32768)return -1;
        try{
            var json=new JavaScriptSerializer {MaxJsonLength=32768,RecursionLimit=12};
            var root=(Dictionary<string,object>)json.DeserializeObject(response);
            var rows=(object[])root["choices"];
            var row=(Dictionary<string,object>)rows[0];
            var m=(Dictionary<string,object>)row["message"];
            var r=(Dictionary<string,object>)json.DeserializeObject((string)m["content"]);
            if(r.Count!=1||!(r["index"] is int))return -1;
            int i=(int)r["index"];return i>=0&&i<count?i:-1;
        }catch(Exception){return -1;}
    }
    // One explicit request per click. A remote model may only rank the
    // displayed local words. It cannot write to the editor or call SendInput.
    void RankWord(string data)
    {
        CancelCloud();
        string[] parts=data.Split(':');
        if(parts.Length!=3||!Regex.IsMatch(parts[0],@"\A[0-9]{1,9}\z"))return;
        string id=parts[0],prefix=parts[1];
        string[] choices=parts[2].Split(',');
        string key=CloudKey;
        if(outputMode!=null||!AllowedWords(choices,prefix)||String.IsNullOrWhiteSpace(key)){
            Notify("cloud:result:"+id+":-1");return;
        }
        const string prompt="Rank the listed English spellings after the provided previous words. Keep index 0 when unsure. Return JSON with only a zero-based integer index, e.g. {\"index\":0}.";
        SendRank("cloud:result:"+id+":",prompt,new JavaScriptSerializer().Serialize(new {prefix=prefix,choices=choices}),choices.Length,3200);
    }
    async void SendRank(string reply,string system,object user,int limit,int deadline)
    {
        string key=CloudKey;
        if(outputMode!=null||String.IsNullOrWhiteSpace(key)){Notify(reply+"-1");return;}
        var ticket=cloudTicket=new CancellationTokenSource(deadline);
        int index=-1;
        try{
            var json=new JavaScriptSerializer();
            var payload=new {
                model="deepseek-flash", stream=false,max_tokens=32,
                response_format=new { type="json_object" },thinking=new { type="disabled" },
                messages=new object[]{
                    new {role="system",content=system},
                    new {role="user",content=user}
                }
            };
            using(var http=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false,UseCookies=false})){
                http.MaxResponseContentBufferSize=32768;
                http.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",key);
                using(var content=new StringContent(json.Serialize(payload),Encoding.UTF8,"application/json"))
                using(var response=await http.PostAsync("https://api.deepseek.com/chat/completions",content,ticket.Token)){
                    if(response.IsSuccessStatusCode)index=ReadIndex(await response.Content.ReadAsStringAsync(),limit);
                }
            }
        }catch(Exception){} // Never include credentials, context or transport errors in logs.
        finally{
            if(cloudTicket==ticket){
                cloudTicket=null;
                Notify(reply+(ticket.IsCancellationRequested||outputMode!=null?-1:index));
            }
            ticket.Dispose();
        }
    }
}
