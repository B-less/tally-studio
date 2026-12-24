using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Win32;
namespace Tally.Desktop;

public partial class MainWindow : Window
{
    private readonly EngineClient client=new();
    private readonly MonitorWall wall=new();
    private readonly DispatcherTimer poll=new(){Interval=TimeSpan.FromMilliseconds(135)};
    private readonly DispatcherTimer saveDelay=new(){Interval=TimeSpan.FromMilliseconds(850)};
    private readonly SemaphoreSlim gate=new(1,1);
    private readonly MonitorHost[] hosts=new MonitorHost[7];
    private readonly Button[] tiles=new Button[5],keys=new Button[4],channels=new Button[8],tabs=new Button[3];
    private readonly Border[] rims=new Border[5];
    private static readonly string[] Inputs=["Black","Camera","Video","Orbit","Dusk"];
    private static readonly string[] Effects=["Fade","Wipe","Slide","Fly","Zoom","Cube","Merge","Stinger"];
    private static readonly Brush Mint=Paint("#52DFBF"),Rose=Paint("#FF7789"),Dark=Paint("#0E1926"),
        PanelInk=Paint("#273547"),Soft=Paint("#B3C6DA"),Lilac=Paint("#BFB0FF");
    private Reply? state;
    private bool busy,closed,syncing,sendingBar,resetBar,connected;
    private int? queued;
    private string? recovery,lastFingerprint;
    private Project? pendingSave;
    private int tab,channel,scene=3,slot;
    private Button? moveA,moveB;
    private TextBlock? cameraDetail,fileDetail;
    private static Brush Paint(string color){
        var brush=(SolidColorBrush)new BrushConverter().ConvertFromString(color)!;brush.Freeze();return brush;
    }
    private static Button Key(Panel parent,string text,Action invoke){
        var button=new Button{Content=text,Padding=new Thickness(4,7,4,7),MinHeight=30};
        button.Click+=(_,_)=>invoke();parent.Children.Add(button);return button;
    }
    private static void Mark(Button b,bool on,Brush color){
        b.Background=on?color:PanelInk;b.Foreground=on?Dark:Brushes.White;
    }
    public MainWindow(){
        InitializeComponent();
        hosts[0]=PreviewHost;hosts[1]=ProgramHost;
        for(int i=0;i<5;i++){
            int n=i;
            var column=new DockPanel();
            var rim=new Border{BorderBrush=PanelInk,BorderThickness=new Thickness(1),CornerRadius=new CornerRadius(5),
                Background=Brushes.Black,Child=column,Margin=new Thickness(0,0,7,0)};
            rims[i]=rim;Sources.Children.Add(rim);
            var b=Key(column,Inputs[i],()=>Cue(n));tiles[i]=b;
            b.Margin=new Thickness(0);b.Padding=new Thickness(1,4,1,4);
            DockPanel.SetDock(b,Dock.Bottom);
            var host=new MonitorHost{Pressed=()=>Cue(n)};
            hosts[i+2]=host;column.Children.Add(new WideFrame{Child=host});
        }
        for(int i=0;i<4;i++){
            int n=i;keys[i]=Key(Keys,"",async ()=>{
                await SendMix(new{action="key",index=n},true);
            });
        }
        for(int i=0;i<8;i++){
            int n=i;channels[i]=Key(Channels,$"{i+1}",async ()=>{
                if(state==null)return;
                Overlay o=state.Mix.Overlays[n];
                if(!o.On&&!Available(o.Source)){Note.Text="Open this overlay’s input first.";return;}
                await SendMix(new{action="overlay",index=n,value=o with{On=!o.On}});
            });
        }
        string[] labels=["Transition","Overlays","Layers"];
        for(int i=0;i<tabs.Length;i++){
            int n=i;tabs[i]=Key(Tabs,labels[i],()=>{tab=n;Edit();});
        }
        poll.Tick+=async (_,_)=>{if(!busy&&!closed)await Run(()=>client.Send(),false);};
        saveDelay.Tick+=(_,_)=>FlushProject();
        Enable();
    }
    private async void OnLoaded(object sender,RoutedEventArgs e){
        await Start();
        if(App.Probe)await ConsoleProbe();
    }
    private void OnClosed(object? sender,EventArgs e){
        closed=true;poll.Stop();FlushProject();wall.Dispose();client.Dispose();
    }
    private async void ConnectAgain(object sender,RoutedEventArgs e)=>await Start();
    private async Task Start(){
        await Run(async ()=>{
            await client.Connect();
            var r=await client.Send();
            recovery=null;
            if(!App.Probe&&r.Camera.State=="closed"&&r.File.State=="closed"&&r.Mix.Pg==0&&r.Mix.Pv==3){
                foreach(string name in new[]{Project.Recovery,Project.Recovery+".bak"}){
                    try{Project.Read(name);recovery=name;break;}catch{}
                }
            }
            lastFingerprint=Project.Capture(r).Fingerprint();
            if(recovery!=null)Note.Text="A saved session is available. Recover reopens the saved inputs.";
            poll.Start();return r;
        },true,true);
    }
    private void FlushProject(){
        saveDelay.Stop();
        if(pendingSave is not {} p)return;
        try{p.Write(Project.Recovery);pendingSave=null;}
        catch(Exception ex){Note.Text="Autosave failed. "+ex.Message;}
    }
    private bool Available(int i)=>i switch{1=>state?.Camera.CanShow==true,2=>state?.File.CanShow==true,_=>true};
    private void Enable(){
        Workspace.IsEnabled=state!=null&&connected;
        OpenProjectButton.IsEnabled=SaveButton.IsEnabled=state!=null&&connected;
        RestoreButton.Visibility=recovery!=null&&state!=null?Visibility.Visible:Visibility.Collapsed;
        Reconnect.Visibility=state==null&&!busy?Visibility.Visible:Visibility.Collapsed;
        if(state is not {} s)return;
        bool idle=!s.Auto&&s.Progress==0;
        for(int i=0;i<5;i++)tiles[i].IsEnabled=idle&&Available(i);
        foreach(var b in keys)b.IsEnabled=idle;
        CameraOpen.IsEnabled=idle&&s.Camera.State is "closed" or "error";
        CameraClose.IsEnabled=idle&&s.Camera.State!="closed";
        Choose.IsEnabled=idle&&s.File.State!="opening";FileClose.IsEnabled=idle&&s.File.State!="closed";
        Bar.IsEnabled=!s.Auto;AutoTake.IsEnabled=!s.Auto;
        OpenProjectButton.IsEnabled=idle;RestoreButton.IsEnabled=idle;
    }
    private void ShowReply(Reply r,bool edit){
        state=r;Mix m=r.Mix;
        fadeMs=m.BlackMs;
        bool live=wall.Attach(r.Atlas,hosts);
        Signal.Text=live?$"Engine connected    ·    Monitors up to {r.MonitorHz} fps":"Engine connected    ·    Monitors unavailable";
        Signal.Foreground=live?Mint:Rose;
        PreviewName.Text=SourceName(m.Pv);
        ProgramName.Text=r.BlackLevel>=.999?"Faded to black":r.Progress>0?
            $"{SourceName(m.Pg)}   →   {SourceName(m.Pv)}":SourceName(m.Pg);
        Counters.Text=$"{r.Adapter}     /     {r.Presented:N0} presented     ·     {r.Late:N0} missed deadlines     ·     {r.Busy:N0} busy or hidden     /     Video only";
        for(int i=0;i<5;i++){
            var src=i==1?r.Camera:i==2?r.File:null;
            string title=Inputs[i];
            if(src!=null&&!src.CanShow)title+=" · "+(src.State=="closed"?"off":src.State);
            if(i==2&&src?.State=="ended")title+=" · end";
            tiles[i].Content=title;
            tiles[i].ToolTip=src?.Summary??"Select for Preview";
            var accent=m.Pg==i?Rose:m.Pv==i?Mint:PanelInk;
            rims[i].BorderBrush=accent;Mark(tiles[i],m.Pg==i||m.Pv==i,accent);
        }
        CameraOpen.ToolTip=r.Camera.Summary;Choose.ToolTip=r.File.Summary;
        if(cameraDetail!=null)cameraDetail.Text="Camera   "+r.Camera.Summary;
        if(fileDetail!=null)fileDetail.Text="Video   "+r.File.Summary;
        ErrorText.Text=string.Join("   ",new[]{r.Camera.Detail,r.File.Detail}.Where(x=>x!=""));
        for(int i=0;i<4;i++){
            var k=m.Keys[i];keys[i].Content=Effects[k.Effect];keys[i].ToolTip=$"Preset {i+1}  •  {k.Ms} ms";
            Mark(keys[i],m.Selected==i,Lilac);
        }
        Black.Content=m.Black?"Restore video":"Fade to black";Mark(Black,m.Black,Rose);
        for(int i=0;i<8;i++){
            var o=m.Overlays[i];channels[i].Content=$"{i+1}  {(o.On?"IN":"–")}";
            channels[i].ToolTip=$"{Inputs[o.Source]} • {(o.On?"Remove from":"Add to")} Program";
            Mark(channels[i],o.On,Rose);
        }
        syncing=true;
        if(!sendingBar&&!Bar.IsMouseCaptureWithin)Bar.Value=1000*r.Progress;
        syncing=false;
        ProgressLabel.Text=r.Progress.ToString("P0");
        if(edit)Edit();
        if(tab==2&&moveA!=null&&moveB!=null){
            Mark(moveA,!m.Scenes[scene].LayoutB,Mint);Mark(moveB,m.Scenes[scene].LayoutB,Mint);
        }
        var project=Project.Capture(r);var fingerprint=project.Fingerprint();
        if(!App.Probe&&lastFingerprint!=fingerprint){
            lastFingerprint=fingerprint;pendingSave=project;recovery=null;
            saveDelay.Stop();saveDelay.Start();
        }
    }
    private string SourceName(int id)=>id==2&&state?.FilePath.Length>0?Path.GetFileName(state.FilePath):Inputs[id];
    private async Task Run(Func<Task<Reply>> work,bool command=true,bool edit=false){
        if(closed||(!command&&busy))return;
        await gate.WaitAsync();
        if(closed){gate.Release();return;}
        busy=true;
        if(command)Note.Text="";
        try{
            Reply s=await work();if(closed)return;
            connected=true;
            ShowReply(s,edit);
        }catch(Rejected ex){Note.Text=ex.Message;}
        catch(Exception ex){
            if(App.Probe) File.AppendAllText(Path.Combine(AppContext.BaseDirectory,"console-test.txt"),ex.ToString()+"\n");
            poll.Stop();client.Dispose();wall.Dispose();state=null;connected=false;
            Signal.Text="Engine disconnected";Signal.Foreground=Rose;Note.Text=ex.Message;
        }finally{busy=false;gate.Release();if(!closed)Enable();}
    }
    private Task SendMix(object body,bool edit=false)=>Run(()=>client.Send("mix",body:body),true,edit);
    private async void Cue(int input){
        if(!tiles[input].IsEnabled||!connected)return;
        await SendMix(new{action="preview",input});
    }
    private async void TakeCut(object sender,RoutedEventArgs e)=>await SendMix(new{action="cut"});
    private async void TakeAuto(object sender,RoutedEventArgs e)=>await SendMix(new{action="auto"});
    private int fadeMs=600;
    private async void ToggleBlack(object sender,RoutedEventArgs e){
        if(state!=null)await SendMix(new{action="black",ms=fadeMs});
    }
    private async void SlideBar(object sender,RoutedPropertyChangedEventArgs<double> e){
        if(syncing||state==null||state.Auto)return;
        int pos=(int)Math.Round(e.NewValue);
        if(resetBar&&Bar.IsMouseCaptureWithin)return;
        resetBar=false;queued=pos;
        if(sendingBar)return;
        sendingBar=true;
        try{
            while(queued is int position&&!closed){
                queued=null;
                await SendMix(new{action="bar",position});
                if(position==1000){
                    queued=null;resetBar=true;break;
                }
            }
        }finally{
            sendingBar=false;
            if(resetBar){syncing=true;Bar.Value=0;syncing=false;
                if(Bar.IsMouseCaptureWithin)System.Windows.Input.Mouse.Capture(null);
                resetBar=false;}
        }
    }
    private static bool Confirm(string question)=>MessageBox.Show(question,"Tally Studio",
        MessageBoxButton.YesNo,MessageBoxImage.Question,MessageBoxResult.No)==MessageBoxResult.Yes;
    private async Task InputCommand(string op,string? arg=null){
        if(state==null)return;
        int id=op=="file.open"||arg=="file"?2:1;
        var m=state.Mix;
        if((m.Pg==id||m.Overlays.Any(o=>o.On&&o.Source==id)||m.Scenes[m.Pg].Layers.Any(l=>l.Enabled&&l.Source==id))
           &&!Confirm("This changes an input used on Program. Continue?"))return;
        await Run(()=>client.Send(op,arg));
    }
    private async void OpenCamera(object s,RoutedEventArgs e)=>await InputCommand("camera.open");
    private async void CloseCamera(object s,RoutedEventArgs e)=>await InputCommand("source.close","camera");
    private async void CloseFile(object s,RoutedEventArgs e)=>await InputCommand("source.close","file");
    private async void ChooseFile(object s,RoutedEventArgs e){
        var dlg=new OpenFileDialog{Filter="Video|*.mp4;*.mov;*.mkv;*.avi;*.ts;*.webm",CheckFileExists=true};
        if(dlg.ShowDialog(this)==true)await InputCommand("file.open",dlg.FileName);
    }
    private void SaveProject(object s,RoutedEventArgs e){
        var dlg=new SaveFileDialog{Filter="Tally project|*.json",FileName="Studio.json"};
        if(dlg.ShowDialog(this)!=true||state==null)return;
        try{Project.Capture(state).Write(dlg.FileName);Note.Text="Project saved.";}
        catch(Exception ex){Note.Text=ex.Message;}
    }
    private async void Restore(object s,RoutedEventArgs e){if(recovery!=null)await LoadProject(recovery);}
    private async void OpenProject(object s,RoutedEventArgs e){
        var dlg=new OpenFileDialog{Filter="Tally project|*.json",CheckFileExists=true};
        if(dlg.ShowDialog(this)==true)await LoadProject(dlg.FileName);
    }
    private async Task LoadProject(string path){
        Project p;
        try{p=Project.Read(path);}
        catch(Exception ex){Note.Text=ex.Message;return;}
        if(new[]{p.FilePath,p.Stinger}.Any(f=>f!=""&&!File.Exists(f))){Note.Text="Project media is missing.";return;}
        if(!Confirm($"Replace the current mix?\nCamera will {(p.Camera?"open":"stay off")}.\nVideo file  {p.FilePath}\nStinger  {p.Stinger}"))return;
        await Run(async ()=>{
            if(p.Mix!=null)await client.Send("mix",body:new{action="validate",value=p.Mix});
            await client.Send("stinger.load",p.Stinger);
            await client.Send("source.close","file");
            var r=await client.Send("source.close","camera");
            if(p.Camera)r=await client.Send("camera.open");
            if(p.FilePath!="")r=await client.Send("file.open",p.FilePath);
            for(int i=0;i<100&&!closed&&(r.Camera.State=="opening"||r.File.State=="opening");i++){
                await Task.Delay(100);r=await client.Send();
            }
            int id=Array.IndexOf(new[]{"black","camera","file","orbit","dusk"},p.Program);
            var mix=p.Mix??(r.Mix with{Pg=id,Pv=3,Black=false,Scenes=r.Mix.Scenes.Select(sc=>sc with{
                Layers=sc.Layers.Select(l=>l with{Enabled=false}).ToArray()}).ToArray(),
                Overlays=r.Mix.Overlays.Select(o=>o with{On=false}).ToArray()});
            bool Missing(int n)=>n==1&&!r.Camera.CanShow||n==2&&!r.File.CanShow;
            if(Missing(mix.Pg)||Missing(mix.Pv)){
                Note.Text="A saved source is unavailable. Its bus was set to black.";
                mix=mix with{Pg=Missing(mix.Pg)?0:mix.Pg,Pv=Missing(mix.Pv)?0:mix.Pv};
            }
            recovery=null;
            return await client.Send("mix",body:new{action="restore",value=mix});
        },true,true);
    }
}
