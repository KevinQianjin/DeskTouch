// DeskTouch 4.0 Windows output. No global keyboard hook or clipboard.
using System;
using System.Diagnostics;
using System.Linq;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Windows.Automation;

sealed partial class DeskTouch
{
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
    [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint id,ref ThreadInfo info);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int code);
    [DllImport("user32.dll",SetLastError=true)] static extern bool RegisterHotKey(IntPtr h,int id,uint mods,uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h,int id);
    [DllImport("user32.dll",SetLastError=true)] static extern uint SendInput(uint n,INPUT[] input,int size);
    [StructLayout(LayoutKind.Sequential)]
    struct ThreadInfo {
        public int cbSize;public uint flags;
        public IntPtr active,focus,capture,menuOwner,moveSize,caret;
        public int l,t,r,b;
    }
    // x64 INPUT is a DWORD + 4 bytes alignment + 32-byte union.
    [StructLayout(LayoutKind.Explicit,Size=40)]
    struct INPUT{
        [FieldOffset(0)] public uint type;
        [FieldOffset(8)] public ushort vk;
        [FieldOffset(10)] public ushort scan;
        [FieldOffset(12)] public uint flags;
    }
    const int HotKeyId=0x3D08;
    readonly Timer outputWatch=new Timer{Interval=100};
    readonly Stopwatch uptime=Stopwatch.StartNew();
    string outputMode;
    int outEpoch;
    bool watching,sendingKey,hotkey;
    long armAfter,armBefore,idleUntil,probeAt;
    Target bound;
    readonly Queue<Letter> letters=new Queue<Letter>();
    struct Letter { public int value; public long deadline; }
    internal static bool ParseLetter(string line,string mode,out int ch,out int life)
    {
        ch=life=0;
        if(String.IsNullOrEmpty(line)||line.Length>19||!line.StartsWith("output:key:"))return false;
        string[] parts=line.Substring(11).Split(':');
        return parts.Length==2&&Int32.TryParse(parts[0],out ch)&&CanEmit(mode,ch)&&
          Int32.TryParse(parts[1],out life)&&life>0&&life<=300;
    }
    sealed class Target
    {
        public IntPtr window,focus;
        public uint pid;
        public int[] element;
        public bool Same(Target b)
        {
            return b!=null&&window==b.window&&pid==b.pid&&focus==b.focus&&element.SequenceEqual(b.element);
        }
    }
    static bool Modifiers()
    {
        foreach(int v in new int[]{0x10,0x11,0x12,0x5b,0x5c,0x77})
            if(GetAsyncKeyState(v)<0)return true;
        return false;
    }
    static IntPtr Focus(IntPtr window,out uint pid)
    {
        uint tid=GetWindowThreadProcessId(window,out pid);
        ThreadInfo info=new ThreadInfo();
        info.cbSize=Marshal.SizeOf(typeof(ThreadInfo));
        if(tid==0||!GetGUIThreadInfo(tid,ref info)||info.active!=window||info.flags!=0&&info.flags!=1)return IntPtr.Zero;
        return info.focus;
    }
    // Query UIA on a worker thread. Never request window titles, input
    // values, document contents, selected text, or password characters.
    static Target Inspect(IntPtr window,int ownProcess)
    {
        try{
            if(window==IntPtr.Zero||window!=GetForegroundWindow())return null;
            uint pid;
            IntPtr focus=Focus(window,out pid);
            if(focus==IntPtr.Zero||pid==ownProcess)return null;
            var e=AutomationElement.FocusedElement;
            if(e==null||!e.Current.HasKeyboardFocus||!e.Current.IsEnabled||e.Current.IsOffscreen)return null;
            if(e.Current.ProcessId!=pid)return null;
            object pw=e.GetCurrentPropertyValue(AutomationElement.IsPasswordProperty,true);
            if(!(pw is bool)||(bool)pw)return null;
            var type=e.Current.ControlType;
            if(type!=ControlType.Edit&&type!=ControlType.Document)return null;
            object pattern;
            if(e.TryGetCurrentPattern(ValuePattern.Pattern,out pattern)){
                if(((ValuePattern)pattern).Current.IsReadOnly)return null;
            }else if(e.TryGetCurrentPattern(TextPattern.Pattern,out pattern)){
                var selection=((TextPattern)pattern).GetSelection();
                if(selection==null||selection.Length!=1)return null;
                object ro=selection[0].GetAttributeValue(TextPattern.IsReadOnlyAttribute);
                if(!(ro is bool)||(bool)ro)return null;
            }else return null;
            int[] key=e.GetRuntimeId();
            if(key==null||key.Length==0)return null;
            return new Target {window=window,focus=focus,pid=pid,element=key};
        }catch(Exception){return null;}
    }
    static bool Foreground(Target t)
    {
        uint pid;
        return t!=null&&GetForegroundWindow()==t.window&&Focus(t.window,out pid)==t.focus&&pid==t.pid;
    }
    internal static bool CanEmit(string mode,int ch)
    {
        if(mode=="raw")return ch>=32&&ch<=126;
        return mode=="ime"&&((ch>='a'&&ch<='z')||(ch>='0'&&ch<='9')||ch==32);
    }
    static bool Emit(string mode,int ch,Target t)
    {
        if(!CanEmit(mode,ch)||!Foreground(t)||Modifiers()||IntPtr.Size!=8)return false;
        var down=new INPUT{type=1};
        if(mode=="raw"){down.scan=(ushort)ch;down.flags=4;}
        else down.vk=(ushort)(ch>='a'&&ch<='z'?ch-32:ch);
        var up=down;up.flags|=2;
        return Foreground(t)&&SendInput(2,new[]{down,up},Marshal.SizeOf(typeof(INPUT)))==2;
    }
    protected override void WndProc(ref Message m)
    {
        if(m.Msg==0x0312&&m.WParam.ToInt32()==HotKeyId)StopOutput("stopped");
        base.WndProc(ref m);
    }
    void SetupOutput()
    {
        outputWatch.Tick+=async (s,e)=>{
            if(outputMode==null)return;
            var time=uptime.ElapsedMilliseconds;
            if(bound!=null&&(!Foreground(bound)||Modifiers()||time>=idleUntil)){StopOutput("lost");return;}
            if(bound==null&&time>armBefore){StopOutput("unsafe");return;}
            if(watching||sendingKey||time<armAfter||time<probeAt)return;
            var hwnd=GetForegroundWindow();
            if(bound==null&&(hwnd==IntPtr.Zero||hwnd==Handle))return;
            watching=true;
            int epoch=outEpoch,own=Process.GetCurrentProcess().Id;
            var probe=Task.Run(()=>Inspect(hwnd,own));
            var done=await Task.WhenAny(probe,Task.Delay(370));
            if(epoch!=outEpoch)return;
            watching=false;
            Target candidate=done==probe?probe.Result:null;
            if(!Foreground(candidate)||bound!=null&&!bound.Same(candidate)){
                StopOutput(bound==null?"unsafe":"lost");return;
            }
            if(bound==null){
                if(Modifiers()){StopOutput("unsafe");return;}
                bound=candidate;idleUntil=uptime.ElapsedMilliseconds+120000;
                Notify("output:bound:"+outputMode);
            }
            probeAt=uptime.ElapsedMilliseconds+180;
        };
    }
    void StopOutput(string reason)
    {
        outEpoch++;outputWatch.Stop();letters.Clear();watching=false;sendingKey=false;bound=null;outputMode=null;
        if(hotkey){UnregisterHotKey(Handle,HotKeyId);hotkey=false;}
        if(reason!=null)Notify("output:"+reason);
    }
    void HandleOutput(string message)
    {
        if(message=="output:stop"){StopOutput("stopped");return;}
        if(message=="output:arm:raw"||message=="output:arm:ime"){
            if(GetForegroundWindow()!=Handle){StopOutput("unsafe");return;}
            CancelCloud();StopOutput(null);
            if(!RegisterHotKey(Handle,HotKeyId,0x4000,0x77)){StopOutput("hotkey");return;}
            hotkey=true;outputMode=message.Substring(11);
            armAfter=uptime.ElapsedMilliseconds+3200;
            probeAt=armAfter;armBefore=armAfter+11700;
            Notify("output:arming");outputWatch.Start();return;
        }
        if(outputMode==null||bound==null||!message.StartsWith("output:key:"))return;
        int ch,life;
        if(!ParseLetter(message,outputMode,out ch,out life))return;
        if(letters.Count>=3||!Foreground(bound)||Modifiers()){StopOutput("lost");return;}
        letters.Enqueue(new Letter{value=ch,deadline=uptime.ElapsedMilliseconds+life});
        if(!sendingKey)Deliver();
    }
    async void Deliver()
    {
        // A pending seam and a later confirmed stroke may resolve on the
        // same frame. Preserve their order while rechecking identity and
        // per-stroke freshness for every single character.
        int epoch=outEpoch,own=Process.GetCurrentProcess().Id;
        var target=bound;
        sendingKey=true;
        while(letters.Count>0&&epoch==outEpoch){
            var next=letters.Dequeue();
            int budget=(int)Math.Min(160L,next.deadline-uptime.ElapsedMilliseconds);
            if(budget<=0||!Foreground(target)||Modifiers()){StopOutput("lost");return;}
            var probe=Task.Run(()=>Inspect(target.window,own));
            var done=await Task.WhenAny(probe,Task.Delay(budget));
            if(outEpoch!=epoch)return;
            if(done!=probe||uptime.ElapsedMilliseconds>=next.deadline||!target.Same(probe.Result)||
               !Emit(outputMode,next.value,target)){StopOutput("lost");return;}
            idleUntil=uptime.ElapsedMilliseconds+120000;
        }
        if(outEpoch==epoch)sendingKey=false;
    }
}
