using System.IO;
using System.Windows;
namespace Tally.Desktop;
public partial class MainWindow
{
    // Only invoked by --console-test against a separately named WARP test pipe.
    private async Task ConsoleProbe(){
        string log=Path.Combine(AppContext.BaseDirectory,"console-test.txt");
        string project=Path.Combine(Path.GetTempPath(),Guid.NewGuid()+".json");
        void Require(bool ok,string why){
            if(!ok)throw new InvalidOperationException(why+" "+Signal.Text+" "+Note.Text);
        }
        try{
            Require(state!=null,"Engine connection");
            Require(hosts.All(h=>h.Handle!=0),"Monitor HWND creation");
            for(int i=0;i<120&&wall.Frames<2;i++)await Task.Delay(100);
            Require(wall.Frames>=2,"Shared monitor frames");
            poll.Stop();
            await gate.WaitAsync();gate.Release();
            Require(state!.Mix.Pg==0&&state.Mix.Pv==3,"Default routing");
            await SendMix(new{action="cut"});
            Require(state.Mix.Pg==3,"Take Orbit");
            await SendMix(new{action="preview",input=4});
            await SendMix(new{action="auto"});
            await Task.Delay(850);
            await Run(()=>client.Send(),false);
            Require(state.Mix.Pg==4&&state.Mix.Pv==3,"Auto to Dusk");
            tab=1;Edit();
            var overlay=state.Mix.Overlays[7] with{On=true};
            await SendMix(new{action="overlay",index=7,value=overlay});
            tab=2;Edit();
            var layer=state.Mix.Scenes[4].Layers[9] with{Enabled=true,Source=3};
            await SendMix(new{action="layer",input=4,index=9,value=layer});
            await SendMix(new{action="move",input=4,layoutB=true,ms=200});
            var saved=Project.Capture(state);
            saved.Write(project);
            var restored=Project.Read(project);
            await SendMix(new{action="cut"});
            await SendMix(new{action="restore",value=restored.Mix},true);
            Require(state.Mix.Pg==4&&state.Mix.Overlays[7].On&&state.Mix.Scenes[4].Layers[9].Enabled&&
                    state.Mix.Scenes[4].LayoutB,"Project round trip");
            File.WriteAllText(log,$"Rendered {state.Rendered} frames. Received {wall.Frames} shared GPU frames. Console checks passed.");
            Application.Current.Shutdown(0);
        }catch(Exception ex){
            File.WriteAllText(log,ex.ToString());
            Application.Current.Shutdown(6);
        }finally{if(File.Exists(project))File.Delete(project);}
    }
}
