using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using Microsoft.Win32;
namespace Tally.Desktop;

public partial class MainWindow
{
    private void Heading(string text){
        Inspector.Children.Add(new TextBlock{Text=text,Style=(Style)FindResource("Heading"),Margin=new Thickness(0,9,0,6)});
    }
    private static TextBlock Caption(Panel panel,string text){
        var label=new TextBlock{Text=text,TextWrapping=TextWrapping.Wrap,Foreground=Soft,FontSize=12,
            Margin=new Thickness(0,4,2,2)};
        panel.Children.Add(label);return label;
    }
    private UniformGrid Row(int n=2){
        var r=new UniformGrid{Columns=n};Inspector.Children.Add(r);return r;
    }
    private static StackPanel Column(Panel parent){
        var panel=new StackPanel();parent.Children.Add(panel);return panel;
    }
    private static ComboBox Select(Panel parent,string label,string[] values,int index){
        var col=Column(parent);Caption(col,label);
        var combo=new ComboBox{ItemsSource=values,SelectedIndex=index};
        col.Children.Add(combo);return combo;
    }
    private static Func<int> Field(Panel parent,string label,int value,int min,int max){
        var col=Column(parent);Caption(col,label);
        var entry=new TextBox{Text=value.ToString(),ToolTip=$"{min} to {max}"};
        col.Children.Add(entry);
        return ()=>{
            if(!int.TryParse(entry.Text,out int i)||i<min||i>max){
                entry.Focus();entry.SelectAll();
                throw new Rejected($"{label} must be between {min} and {max}.");
            }
            return i;
        };
    }
    private Func<Box> TransformFields(Box box,bool crop){
        var xy=Row(2);
        var x=Field(xy,"Left %",box.X,-100,100);var y=Field(xy,"Top %",box.Y,-100,100);
        var wh=Row(crop?3:2);
        var w=Field(wh,"Width %",box.W,1,200);var h=Field(wh,"Height %",box.H,1,200);
        if(!crop)return ()=>box with{X=x(),Y=y(),W=w(),H=h()};
        var a=Field(wh,"Angle °",box.Angle,-360,360);
        var trim=Row(4);
        var l=Field(trim,"Crop L",box.Left,0,99);var u=Field(trim,"Top",box.Top,0,99);
        var r=Field(trim,"Right",box.Right,0,99);var d=Field(trim,"Base",box.Bottom,0,99);
        return ()=>new Box(x(),y(),w(),h(),a(),l(),u(),r(),d());
    }
    private Button Apply(Panel panel,string label,Func<Task> action){
        var button=Key(panel,label,async ()=>{
            try{await action();}catch(Rejected e){Note.Text=e.Message;}
        });
        Mark(button,true,Mint);button.Margin=new Thickness(0,5,5,6);return button;
    }
    private void Edit(){
        if(state==null)return;
        Inspector.Children.Clear();moveA=moveB=null;
        for(int i=0;i<3;i++)Mark(tabs[i],tab==i,Lilac);
        if(tab==0)TransitionEditor(state);
        else if(tab==1)OverlayEditor(state.Mix);
        else LayerEditor(state.Mix);
    }
    private void TransitionEditor(Reply reply){
        var m=reply.Mix;int index=m.Selected;var preset=m.Keys[index];
        Heading($"Transition preset {index+1}");
        var line=Row();
        var effect=Select(line,"Effect",Effects,preset.Effect);
        var time=Field(line,"Duration (ms)",preset.Ms,50,10000);
        Apply(Inspector,"Save preset",async ()=>{
            var value=new Preset(effect.SelectedIndex,time());
            await SendMix(new{action="key",index,value},true);
        });
        Caption(Inspector,"Choose a preset beside Auto. Drag the T-bar for manual control, or use Auto to finish the move.");
        Heading("Fade to black");
        fadeMs=m.BlackMs;
        int previous=fadeMs;
        var duration=Field(Inspector,"Duration (ms)",previous,50,10000);
        Apply(Inspector,"Set fade duration",async ()=>{
            int ms=duration();
            await SendMix(new{action="blackTime",ms},true);
        });
        Heading("Alpha stinger");
        Caption(Inspector,reply.Stinger==""?"Built-in diagonal sweep":Path.GetFileName(reply.Stinger));
        var row=Row();
        Key(row,"Load PNGs",async ()=>{
            var dlg=new OpenFileDialog{Title="Choose first numbered PNG",Filter="PNG frames|*.png"};
            if(dlg.ShowDialog(this)==true)await Run(()=>client.Send("stinger.load",dlg.FileName),true,true);
        });
        if(reply.Stinger!="")Key(row,"Use built-in",async ()=>await Run(()=>client.Send("stinger.load",""),true,true));
        var point=Field(Inspector,"Switch point (%)",m.CutPoint,1,99);
        Apply(Inspector,"Set switch point",()=>SendMix(new{action="point",value=point()},true));
        Caption(Inspector,"Load the first of 2–180 numbered transparent PNGs. Up to 256 MiB decoded. Set a preset to Stinger to use it.");
        Heading("Signal");
        cameraDetail=Caption(Inspector,"Camera   "+reply.Camera.Summary);
        fileDetail=Caption(Inspector,"Video   "+reply.File.Summary);
        Caption(Inspector,"Close this panel to keep Program running. Close the separate Program window to stop the engine.");
    }
    private void OverlayEditor(Mix mix){
        int index=channel;var o=mix.Overlays[index];
        var row=Row();
        var pick=Select(row,"Channel",Enumerable.Range(1,8).Select(i=>$"Overlay {i}").ToArray(),index);
        pick.SelectionChanged+=(_,_)=>{if(pick.SelectedIndex>=0){channel=pick.SelectedIndex;Edit();}};
        var input=Select(row,"Raw source",Inputs,o.Source);
        Heading("Placement");
        var box=TransformFields(o.Box,false);
        var line=Row();var border=Field(line,"Border (px)",o.Border,0,40);
        var color=Select(line,"Color",["White","Mint","Coral","Gold","Black"],o.Color);
        Heading("Motion");
        string[] moves=["Fade","Wipe","From right","From below","Scale"];
        var motion=Row();var enter=Select(motion,"In",moves,o.Enter);
        var exit=Select(motion,"Out",["Fade","Wipe","To right","To bottom","Scale"],o.Exit);
        var durations=Row();
        var inMs=Field(durations,"In (ms)",o.InMs,50,10000);var outMs=Field(durations,"Out (ms)",o.OutMs,50,10000);
        Apply(Inspector,$"Apply to overlay {index+1}",async ()=>{
            if(state==null)return;
            var value=new Overlay(input.SelectedIndex,border(),color.SelectedIndex,enter.SelectedIndex,
                exit.SelectedIndex,inMs(),outMs(),box(),state.Mix.Overlays[index].On);
            if(value.On&&!Available(value.Source))throw new Rejected("Open the selected source before putting it on Program.");
            await SendMix(new{action="overlay",index,value},true);
        });
        Caption(Inspector,"Use the numbered keys below the source tiles to take overlays in and out. Higher channels appear on top. Changes to active channels go live immediately.");
    }
    private void LayerEditor(Mix mix){
        int input=scene,index=slot;
        Scene layout=mix.Scenes[input];
        Layer l=layout.Layers[index];
        var line=Row();
        var pick=Select(line,"Edit input",Inputs,input);
        var number=Select(line,"Layer",Enumerable.Range(1,10).Select(i=>$"Layer {i}").ToArray(),index);
        pick.SelectionChanged+=(_,_)=>{if(pick.SelectedIndex>=0){scene=pick.SelectedIndex;Edit();}};
        number.SelectionChanged+=(_,_)=>{if(number.SelectedIndex>=0){slot=number.SelectedIndex;Edit();}};
        var choices=Row();
        var src=Select(choices,"Raw source",Inputs,l.Source);
        var active=Select(choices,"Visibility",["Hidden","Visible"],l.Enabled?1:0);
        Heading("Layout A");var a=TransformFields(l.A,true);
        Heading("Layout B");var b=TransformFields(l.B,true);
        Apply(Inspector,"Apply layer",async ()=>{
            Layer value=new(active.SelectedIndex==1,src.SelectedIndex,a(),b());
            if(value.Enabled&&!Available(value.Source))throw new Rejected("Open the selected layer source first.");
            await SendMix(new{action="layer",input,index,value},true);
        });
        var ms=Field(Inspector,"Move all layers (ms)",layout.Ms,50,10000);
        var moves=Row();
        moveA=Apply(moves,"Move to A",()=>SendMix(new{action="move",input,ms=ms(),layoutB=false}));
        moveB=Apply(moves,"Move to B",()=>SendMix(new{action="move",input,ms=ms(),layoutB=true}));
        Mark(moveA,!layout.LayoutB,Mint);Mark(moveB,layout.LayoutB,Mint);
        Caption(Inspector,"Each input has ten independent layers above its base picture. Position, size and crop use percentages. Apply a layer before moving between layouts.");
    }
}
