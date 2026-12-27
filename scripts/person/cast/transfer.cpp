// Bake nearest-surface colour from the original scan. Working in 3D keeps
// UV island boundaries independent of the reduced mesh and new atlas.
#include <algorithm>
#include <cmath>
#include <vector>
#include <array>
#include <cstdint>
using namespace std;
struct V {
    float x,y,z;
    V operator+(V b)const{return {x+b.x,y+b.y,z+b.z};}
    V operator-(V b)const{return {x-b.x,y-b.y,z-b.z};}
    V operator*(float d)const{return {x*d,y*d,z*d};}
    float dot(V b)const{return x*b.x+y*b.y+z*b.z;}
    float at(int i)const{return i==0?x:i==1?y:z;}
    float sq()const{return dot(*this);}
};
struct T { V v[3],uv[3]; V mid; };
struct Box{
    V lo={1e6,1e6,1e6},hi={-1e6,-1e6,-1e6};
    int start,end,left=-1,right=-1;
    void add(V v){
        lo={min(v.x,lo.x),min(v.y,lo.y),min(v.z,lo.z)};
        hi={max(v.x,hi.x),max(v.y,hi.y),max(v.z,hi.z)};
    }
    float dist(V p)const{
        return V{clamp(p.x,lo.x,hi.x)-p.x,clamp(p.y,lo.y,hi.y)-p.y,clamp(p.z,lo.z,hi.z)-p.z}.sq();
    }
};
struct Tree{
    vector<Box> nodes;
    vector<T> tris;
    int build(int a,int b){
        int at=nodes.size();
        Box box;box.start=a;box.end=b;
        for(int i=a;i<b;i++)for(V v:tris[i].v)box.add(v);
        nodes.emplace_back();
        if(b-a>8){
            V d=box.hi-box.lo;
            int k=d.x>d.y?0:1;
            if(d.z>d.at(k)) k=2;
            int mid=(a+b)/2;
            nth_element(tris.begin()+a,tris.begin()+mid,tris.begin()+b,[k](const T& x,const T& y){return x.mid.at(k)<y.mid.at(k);});
            box.left=build(a,mid);box.right=build(mid,b);
        }
        nodes[at]=box;return at;
    }
    void visit(int n,V p,float& best,V& uv)const{
        auto& b=nodes[n];
        if(b.left>=0){
            int l=b.left,r=b.right;
            float dl=nodes[l].dist(p),dr=nodes[r].dist(p);
            if(dr<dl){swap(l,r);swap(dl,dr);}
            if(dl<=best)visit(l,p,best,uv);
            if(dr<=best)visit(r,p,best,uv);
            return;
        }
        for(int i=b.start;i<b.end;i++){
            const T& t=tris[i];
            V a=t.v[0],ab=t.v[1]-a,ac=t.v[2]-a,ap=p-a;
            float d=ab.dot(ac),e=ab.sq(),f=ac.sq(),div=e*f-d*d;
            float u=(ap.dot(ab)*f-ap.dot(ac)*d),v=(ap.dot(ac)*e-ap.dot(ab)*d);
            if(div>1e-18 && u>=0 && v>=0 && u+v<=div){
                u/=div;v/=div;
                float ds=(ap-ab*u-ac*v).sq();
                if(ds<best){best=ds;uv=t.uv[0]*(1-u-v)+t.uv[1]*u+t.uv[2]*v;}
            }else for(int j=0;j<3;j++){
                int k=(j+1)%3;
                V dir=t.v[k]-t.v[j],q=p-t.v[j];
                float s=clamp(dir.dot(q)/max(dir.sq(),1e-18f),0.f,1.f),ds=(q-dir*s).sq();
                if(ds<best){best=ds;uv=t.uv[j]*(1-s)+t.uv[k]*s;}
            }
        }
    }
};
struct UV {float x,y;};
extern "C" void transfer(int count,V* points,UV* coords,int size,uint8_t* photo,
                         int faces,V* pos,UV* target,int w,int h,uint8_t* out){
    Tree tree;
    for(int i=0;i<count;i++){
        T t{};
        for(int k=0;k<3;k++){
            UV q=coords[3*i+k];
            t.v[k]=points[3*i+k]; t.mid=t.mid+t.v[k]*(1.f/3);
            t.uv[k]={q.x*size-.5f,q.y*size-.5f,0};
        }
        tree.tris.push_back(t);
    }
    tree.build(0,count);
    vector<float> depth(w*h,-1e6f);
    for(int j=0;j<faces;j++){
        auto a=target[j*3],b=target[j*3+1],c=target[j*3+2];
        float det=(b.x-a.x)*(c.y-a.y)-(c.x-a.x)*(b.y-a.y);
        if(abs(det)<1e-7f)continue;
        for(int y=max(0,(int)floor(min({a.y,b.y,c.y})));y<=min(h-1,(int)ceil(max({a.y,b.y,c.y})));y++)
        for(int x=max(0,(int)floor(min({a.x,b.x,c.x})));x<=min(w-1,(int)ceil(max({a.x,b.x,c.x})));x++){
            float u=((x-a.x)*(c.y-a.y)-(y-a.y)*(c.x-a.x))/det;
            float v=((y-a.y)*(b.x-a.x)-(x-a.x)*(b.y-a.y))/det;
            if(min({u,v,1-u-v})<-.00003f) continue;
            V p=pos[j*3]*(1-u-v)+pos[j*3+1]*u+pos[j*3+2]*v;
            int row=y*w+x;
            if(p.z<depth[row])continue;
            depth[row]=p.z;
            float best=1e6f; V uv{};
            tree.visit(0,p,best,uv);
            float tx=clamp(uv.x,0.f,size-1.001f),ty=clamp(uv.y,0.f,size-1.001f);
            int off=3*(int(ty)*size+int(tx));
            float sx=tx-int(tx),sy=ty-int(ty);
            for(int k=0;k<3;k++){
                auto read=[&](int r){auto b=photo+off+k+3*size*r;return b[0]+sx*(b[3]-b[0]);};
                out[4*row+k]=(uint8_t)(.5f+read(0)*(1-sy)+read(1)*sy);
            }
            out[4*row+3]=255;
        }
    }
}
