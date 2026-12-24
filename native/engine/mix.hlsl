// All dimensions are normalized to the 16:9 signal except for border width in pixels.
cbuffer Params : register(b0) {
    float4 rect;
    float4 crop;
    float4 shape;   // radians, opacity, outline pixels, effect progress
    float4 ink;
    float4 flags;   // mode, effect, seconds, switch point
};
Texture2D a : register(t0);
Texture2D b : register(t1);
Texture2D sting : register(t2);
SamplerState clampLinear : register(s0);
struct Vertex {float4 pos:SV_Position; float2 uv:TEXCOORD;};
Vertex vs(uint i:SV_VertexID){
    Vertex v;
    v.uv=float2((i<<1)&2,i&2);
    v.pos=float4(v.uv*float2(2,-2)+float2(-1,1),0,1);
    return v;
}
float3 art(float2 uv,float tm,bool warm){
    float2 q=(uv-.5)*float2(1.77778,1);
    float h=sin(tm*.76)*.11;
    if(warm){
        float3 sky=lerp(float3(.19,.084,.285),float3(1,.4,.27),saturate(uv.y*1.55));
        float2 p=q-float2(.21+.13*sin(tm*.24),-.08+h*.18);
        float d=length(p);
        sky+=float3(.35,.12,.07)*exp(-6*d);
        float sun=1-smoothstep(.224,.226,d);
        sun*=max(1-smoothstep(.03,.04,p.y),smoothstep(.12,.18,frac(p.y*48)));
        sky=lerp(sky,float3(1,.88,.57),sun);
        for(int k=0;k<5;k++){
            float y=.57+.078*k+.062*sin(q.x*(5+k)+k+tm*.22)+.036*sin(11*q.x+k*.75-tm*.3);
            sky=lerp(sky,lerp(float3(.73,.19,.27),float3(.07,.045,.155),k*.25),smoothstep(y,y+.002,uv.y));
        }
        return sky;
    }
    float3 col=lerp(float3(.022,.055,.18),float3(.015,.26,.34),uv.x);
    float2 z=q-float2(-.21+.12*sin(tm*.41),h);
    float radius=length(z);
    float ang=atan2(z.y,z.x);
    float w=radius+.055*sin(3*ang+tm)+.02*cos(6*ang-tm*.3);
    float bands=smoothstep(.79,.97,cos(w*112-tm*2.1));
    col+=float3(.14,.74,.73)*exp(-abs(w-.34)*7)*(.25+.75*bands);
    col+=float3(.19,.09,.52)*exp(-abs(w-.56)*8);
    col+=float3(.14,.28,.6)*exp(-radius*8);
    return col;
}
float4 ps(Vertex v):SV_Target{
    float2 uv=v.uv;
    float p=shape.w;
    int mode=(int)flags.x;
    if(mode==1||mode==2)return float4(art(uv,flags.z,mode==2),1);
    if(mode==3){
        int fx=(int)flags.y;
        float3 x=a.SampleLevel(clampLinear,uv,0).rgb;
        float3 y=b.SampleLevel(clampLinear,uv,0).rgb;
        float3 outRGB=lerp(x,y,p);
        if(fx==1)outRGB=lerp(x,y,smoothstep(uv.x-.003,uv.x+.003,p*1.006-.003));
        if(fx==2){
            float2 t=uv+float2(p,0);
            outRGB=t.x<1?a.SampleLevel(clampLinear,t,0).rgb:b.SampleLevel(clampLinear,t-float2(1,0),0).rgb;
        }
        if(fx==3){
            float2 t=(uv-float2(1-p,(1-p)*.5))/max(p,.0001);
            if(all(t>=0)&&all(t<=1))outRGB=b.SampleLevel(clampLinear,t,0).rgb;
            else outRGB=x;
        }
        if(fx==4){
            float2 u=(uv-.5)/(1+p*.88)+.5;
            float2 t=(uv-.5)/(.54+p*.46)+.5;
            outRGB=lerp(a.SampleLevel(clampLinear,u,0).rgb,b.SampleLevel(clampLinear,t,0).rgb,p);
        }
        if(fx==5){
            // Project two adjacent faces of a rotating vertical prism.
            float angle=1.57079633*p;
            float c=cos(angle),s=sin(angle);
            float seam=c/max(.001,c+s);
            bool outgoing=uv.x<seam;
            float u=outgoing?uv.x/max(seam,.00001):(uv.x-seam)/max(.00001,1-seam);
            float outer=outgoing?1-u:u;
            float depth=1+.65*outer*s*c*2;
            float2 t=float2(outgoing?u/depth:1-(1-u)/depth,(uv.y-.5)*depth+.5);
            outRGB=outgoing?a.SampleLevel(clampLinear,t,0).rgb*(.55+.45*c):b.SampleLevel(clampLinear,t,0).rgb*(.55+.45*s);
            if(t.y<0||t.y>1)outRGB=0;
        }
        if(fx==7){
            outRGB=p<flags.w?x:y;
            float4 cover;
            if(ink.w>0)cover=sting.SampleLevel(clampLinear,uv,0);
            else {
                float f=p<flags.w?p/flags.w:1+(p-flags.w)/(1-flags.w);
                float d=abs(uv.x-.5+.23*(uv.y-.5)-(f-1)*1.45);
                float alpha=1-smoothstep(.693,.70,d);
                float3 stripe=lerp(float3(.03,.11,.23),float3(.19,.94,.77),smoothstep(.33,.34,d));
                cover=float4(lerp(stripe,float3(.88,1,.96),smoothstep(.58,.6,d)),alpha);
            }
            outRGB=lerp(outRGB,cover.rgb,cover.a);
        }
        return float4(outRGB*(1-ink.x),1);
    }
    float2 pixels=float2(1920,1080);
    float2 q=(uv-rect.xy-rect.zw*.5)*pixels;
    float cs=cos(shape.x),sn=sin(shape.x);
    float2 t=float2(q.x*cs+q.y*sn,-q.x*sn+q.y*cs)/(rect.zw*pixels)+.5;
    if(any(t<0)||any(t>1))discard;
    float2 edge=min(t,1-t)*rect.zw*pixels;

    if(mode==4&&t.x>p)discard;
    if(min(edge.x,edge.y)<shape.z)return float4(ink.rgb,shape.y);
    float3 rgb=a.SampleLevel(clampLinear,lerp(crop.xy,1-crop.zw,t),0).rgb;
    return float4(rgb,shape.y);
}
