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
        async Task Step(string name,object data,bool update=false){
            File.AppendAllText(log,name+" begin "+DateTime.UtcNow.ToString("O")+"\n");
            await SendMix(data,update);
            Require(state!=null&&Note.Text=="",name);
            File.AppendAllText(log,name+" complete "+DateTime.UtcNow.ToString("O")+"\n");
        }
        try{
            Require(state!=null,"Engine connection");
            Require(hosts.All(h=>h.Handle!=0),"Monitor HWND creation");
            for(int i=0;i<120&&wall.Frames<2;i++)await Task.Delay(100);
            Require(wall.Frames>=2,"Shared monitor frames");
            poll.Stop();
            await gate.WaitAsync();gate.Release();
            Require(state!.Mix.Pg==0&&state.Mix.Pv==3,"Default routing");
            await Step("cut",new{action="cut"});
            Require(state.Mix.Pg==3,"Take Orbit");
            await Step("preview",new{action="preview",input=4});
            await Step("auto",new{action="auto"});
            await Task.Delay(850);
            await Run(()=>client.Send(),false);
            Require(state.Mix.Pg==4&&state.Mix.Pv==3,"Auto to Dusk");
            tab=1;Edit();
            var overlay=state.Mix.Overlays[7] with{On=true};
            await Step("overlay",new{action="overlay",index=7,value=overlay});
            tab=2;Edit();
            var layer=state.Mix.Scenes[4].Layers[9] with{Enabled=true,Source=3};
            await Step("layer",new{action="layer",input=4,index=9,value=layer});
            await Step("move",new{action="move",input=4,layoutB=true,ms=200});
            var saved=Project.Capture(state);
            saved.Write(project);
            var restored=Project.Read(project);
            await Step("cut",new{action="cut"});
            await Step("restore",new{action="restore",value=restored.Mix},true);
            Require(state.Mix.Pg==4&&state.Mix.Overlays[7].On&&state.Mix.Scenes[4].Layers[9].Enabled&&
                    state.Mix.Scenes[4].LayoutB,"Project round trip");
            File.AppendAllText(log,$"Rendered {state.Rendered} frames. Received {wall.Frames} shared GPU frames. Console checks passed.");
            Application.Current.Shutdown(0);
        }catch(Exception ex){
            File.AppendAllText(log,ex.ToString());
            Application.Current.Shutdown(6);
        }finally{if(File.Exists(project))File.Delete(project);}
    }
}
