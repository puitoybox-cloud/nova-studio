// Standalone offline verification for stereo, little-endian PCM16 at 48 kHz.
// cc -O3 wav-audit.c -lm -o wav-audit && ./wav-audit reference.wav [other.wav ...]
// K-weighted gated integrated loudness; 4x windowed-sinc peak is an estimate.
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct { int16_t *samples; size_t n; } Wave;
static void fail(const char *s) { fprintf(stderr,"%s\n",s); exit(1); }
static Wave load(const char *name) {
    FILE *f=fopen(name,"rb");
    char id[12];
    if (!f || fread(id,1,12,f)!=12 || memcmp(id,"RIFF",4) || memcmp(id+8,"WAVE",4)) fail("Expected RIFF/WAVE");
    int fmt=0;
    uint32_t size;
    while (fread(id,1,4,f)==4 && fread(&size,4,1,f)==1) {
        long start=ftell(f);
        if (!memcmp(id,"fmt ",4)) {
            uint16_t h[8];
            if (size<16 || fread(h,2,8,f)!=8 || h[0]!=1 || h[1]!=2 || h[2]!=48000 || h[3]!=0 || h[6]!=4 || h[7]!=16) fail("Expected 48k stereo PCM16");
            fmt=1;
        }
        if (!memcmp(id,"data",4)) {
            if (!fmt || size%4 || size<19200*4) fail("Invalid or short WAV");
            Wave w={ malloc(size),size/4 };
            if (!w.samples || fread(w.samples,1,size,f)!=size) fail("Truncated data");
            fclose(f); return w;
        }
        if (fseek(f,start+size+(size&1),SEEK_SET)) fail("Chunk seek failed");
    }
    fail("Missing audio"); return (Wave){0};
}
typedef struct { double a,b; } State;
static double stage(State *s, double x, double b0,double b1,double b2,double a1,double a2){
    double y=b0*x+s->a;
    s->a=b1*x-a1*y+s->b;
    s->b=b2*x-a2*y;
    return y;
}
static double level(double z) {return -0.691+10*log10(z);}
static void measure(Wave w) {
    double *power=calloc(w.n/4800+1,sizeof(double));
    if (!power) fail("Allocation failed");
    State shelf[2]={0}, highpass[2]={0};
    double peak=0, inter=0;
    double kernel[3][32];
    for(int p=0;p<3;p++) {
        double sum=0;
        for(int k=0;k<32;k++){
            double x=M_PI*(k-15-0.25*(p+1));
            sum+=kernel[p][k]=sin(x)/x*(0.42+0.5*cos(x/16)+0.08*cos(x/8));
        }
        for(int k=0;k<32;k++) kernel[p][k]/=sum;
    }
    for(long i=0;i<(long)w.n;i++) for(int c=0;c<2;c++){
        double x=w.samples[i*2+c]/32768.;
        peak=fmax(peak,fabs(x));
        double y=stage(shelf+c,x,1.53512485958697,-2.69169618940638,1.19839281085285,-1.69065929318241,0.73248077421585);
        y=stage(highpass+c,y,1,-2,1,-1.99004745483398,0.99007225036621);
        power[i/4800]+=y*y/19200;
        for(int p=0;p<3;p++){
            double v=0;
            int end=fmin(32,(long)w.n-i+15);
            for(int k=fmax(0,15-i);k<end;k++) v+=w.samples[(i+k-15)*2+c]*kernel[p][k];
            inter=fmax(inter,fabs(v)/32768.);
        }
    }
    double gate=-70, integrated=-INFINITY;
    size_t count=0;
    for(int pass=0;pass<2;pass++){
        double sum=0;
        count=0;
        for(size_t i=3;i<w.n/4800;i++){
            double z=power[i]+power[i-1]+power[i-2]+power[i-3];
            if(level(z)>gate) { sum+=z; count++; }
        }
        integrated=count?level(sum/count):-INFINITY;
        gate=fmax(-70,integrated-10);
    }
    printf("frames=%zu LUFS-I=%.5f sample_peak=%.5f dBFS estimated_4x_peak=%.5f dBTP retained_blocks=%zu last=(%d,%d)\n",w.n,integrated,20*log10(peak),20*log10(fmax(peak,inter)),count,w.samples[2*w.n-2],w.samples[2*w.n-1]);
    free(power);
}
static void compare(Wave a,Wave b) {
    size_t n=a.n<b.n?a.n:b.n, unequal=0,frames=0;
    int maxdiff=0;
    double sum=0,xx=0,xy=0;
    for(size_t i=0;i<n;i++){
        int changed=0;
        for(int c=0;c<2;c++){
            double x=a.samples[2*i+c],y=b.samples[2*i+c],d=x-y;
            if (d) { unequal++; changed=1; }
            maxdiff=fmax(maxdiff,fabs(d));
            sum+=d*d; xx+=x*x; xy+=x*y;
        }
        frames+=changed;
    }
    printf("common=%zu different_frames=%zu different_samples=%zu max_delta_LSB=%d rms_diff_dBFS=%.5f gain=%.8f\n",n,frames,unequal,maxdiff,10*log10(sum/(2*n)/1073741824.),xx?xy/xx:NAN);
}
int main(int argc,char **argv) {
    if(argc<2) fail("Give a reference WAV and optional comparison WAVs.");
    Wave ref=load(argv[1]); puts(argv[1]); measure(ref);
    for(int i=2;i<argc;i++){ Wave b=load(argv[i]); puts(argv[i]); measure(b); compare(ref,b); free(b.samples); }
    free(ref.samples); return 0;
}
