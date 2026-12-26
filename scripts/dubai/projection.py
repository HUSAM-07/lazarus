# The game compresses long distances between landmarks. These control lines
# anchor Downtown, Media City, the Marina, Creek and DXB in that order.
def project(p):
    lon,lat=p
    e=(lon-55.27438)*100780
    n=(lat-25.1972)*110780
    u,v=(e-n)*.707107,-(e+n)*.707107
    def lerp(lines):
        for (a,b),(c,d) in zip(lines,lines[1:]):
            if v<c: return b+(v-a)*(d-b)/(c-a)
        return lines[-1][1]+(v-lines[-1][0])*.57
    z=lerp([(-27700,-14100),(-11000,-5100),(-5000,-2290),(0,0),(11200,3650),(15000,4750),(19000,6990),(26500,10600)])
    x=u*.53 + lerp([(-27000,-500),(-10900,-230),(-5000,460),(0,0),(8500,-90),(15000,-70),(19000,-220),(24500,120)])
    return round(x*2),round(z*2)
