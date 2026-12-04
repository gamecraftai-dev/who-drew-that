// Local fallback word library. [category_en, category_ar, en, ar, hint_en, hint_ar, [facts en], [facts ar]]
const W = [
["Animal","حيوان","Elephant","فيل","It is something big","شيء كبير",["It cannot jump","It talks through ground vibrations","Its skin is very sensitive to sunburn"],["لا يستطيع القفز","يتواصل عبر اهتزازات الأرض","جلده حساس جدا للشمس"]],
["Animal","حيوان","Giraffe","زرافة","It is tall","شيء طويل",["It has the same neck bones count as a human: seven","Its tongue is dark purple","It sleeps only a few minutes at a time"],["عدد فقرات عنقها سبع مثل الإنسان","لسانها بنفسجي غامق","تنام دقائق قليلة فقط"]],
["Animal","حيوان","Camel","جمل","It lives in a hot place","يعيش في مكان حار",["Its hump stores fat, not water","It has three eyelids","It can drink 100 liters in minutes"],["السنام يخزن الدهون وليس الماء","له ثلاثة جفون","يشرب مئة لتر في دقائق"]],
["Animal","حيوان","Penguin","بطريق","It lives somewhere cold","يعيش في مكان بارد",["It cannot fly but swims fast","Males keep the egg warm on their feet","It has a tuxedo look"],["لا يطير لكنه يسبح بسرعة","الذكر يدفئ البيضة فوق قدميه","شكله كأنه يلبس بدلة"]],
["Animal","حيوان","Octopus","أخطبوط","It lives in water","يعيش في الماء",["It has three hearts","Its blood is blue","It has eight arms"],["له ثلاثة قلوب","دمه أزرق","له ثمانية أذرع"]],
["Animal","حيوان","Butterfly","فراشة","It is small and light","شيء صغير وخفيف",["It tastes with its feet","It starts life as a caterpillar","Its wings have tiny scales"],["تتذوق بقدميها","تبدأ حياتها يرقة","أجنحتها مغطاة بحراشف صغيرة"]],
["Animal","حيوان","Shark","قرش","It is dangerous","شيء خطير",["It has no bones, only cartilage","It keeps growing new teeth","It must keep swimming to breathe"],["لا عظام له بل غضروف","تنبت له أسنان جديدة","يجب أن يسبح ليتنفس"]],
["Animal","حيوان","Cat","قط","It lives with people","يعيش مع الناس",["It purrs","It has whiskers for sensing space","It sleeps most of the day"],["يخرخر","شواربه تحس بالمسافات","ينام معظم اليوم"]],
["Object","شيء","Bicycle","دراجة","You can ride it","يمكنك ركوبه",["It has two wheels","It uses pedals","It was invented before the car"],["لها عجلتان","تعمل بالدواسات","اخترعت قبل السيارة"]],
["Object","شيء","Umbrella","مظلة","It protects you","يحميك من شيء",["It opens and closes","Used when it rains","It has a handle and ribs"],["تفتح وتغلق","تستعمل في المطر","لها مقبض وأضلاع"]],
["Object","شيء","Phone","هاتف","Everyone has one","يملكه الجميع",["It has a screen","It has a camera","It fits in a pocket"],["له شاشة","فيه كاميرا","يدخل في الجيب"]],
["Object","شيء","Key","مفتاح","It is small","شيء صغير",["It opens something","It has teeth","Often on a ring"],["يفتح شيئا","له أسنان","غالبا في حلقة"]],
["Object","شيء","Clock","ساعة","It shows something","يعرض شيئا",["It has hands","It goes round","It ticks"],["لها عقارب","تدور","لها دقات"]],
["Object","شيء","Guitar","غيتار","It makes sound","يصدر صوتا",["It has six strings","It has a hollow body","You pluck it"],["له ست أوتار","جسمه مجوف","تعزف عليه بالنقر"]],
["Food","طعام","Pizza","بيتزا","People share it","يتقاسمه الناس",["It is round","It has cheese","It is cut in slices"],["دائرية","فيها جبن","تقطع إلى شرائح"]],
["Food","طعام","Banana","موز","It grows on a tree-like plant","ينمو على نبتة",["It is curved","It has a peel","It is rich in potassium"],["منحني","له قشرة","غني بالبوتاسيوم"]],
["Food","طعام","Watermelon","بطيخ","It is a summer thing","شيء صيفي",["It is 92% water","It has a green rind","It has black seeds"],["معظمه ماء","قشرته خضراء","فيه بذور سوداء"]],
["Food","طعام","Ice cream","آيس كريم","It is cold","شيء بارد",["It melts","It comes in a cone","It has many flavors"],["يذوب","يأتي في كوب مخروطي","نكهاته كثيرة"]],
["Place","مكان","Pyramid","هرم","It is very old","قديم جدا",["It is in Egypt","Made of huge stone blocks","It is a tomb"],["في مصر","مبني من كتل حجرية ضخمة","هو مقبرة"]],
["Place","مكان","Eiffel Tower","برج إيفل","It is a famous landmark","معلم مشهور",["It is in Paris","It is made of iron","It grows taller in summer"],["في باريس","مصنوع من الحديد","يطول في الصيف"]],
["Place","مكان","Beach","شاطئ","It is outside","في الخارج",["It has sand","The sea is next to it","People swim there"],["فيه رمل","البحر بجانبه","يسبح الناس فيه"]],
["Place","مكان","Mosque","مسجد","People gather there","يجتمع فيه الناس",["It has a minaret","It has a dome often","People pray there"],["له مئذنة","غالبا له قبة","يصلي فيه الناس"]],
["Job","مهنة","Doctor","طبيب","It helps people","يساعد الناس",["Wears a white coat","Uses a stethoscope","Works in a hospital"],["يلبس معطفا أبيض","يستعمل سماعة","يعمل في مستشفى"]],
["Job","مهنة","Farmer","فلاح","Works outside","يعمل في الخارج",["Grows food","Works with soil","Wakes up early"],["يزرع الطعام","يعمل بالتربة","يستيقظ باكرا"]],
["Job","مهنة","Pilot","طيار","Works up high","يعمل في الأعلى",["Flies planes","Wears a uniform with wings badge","Talks to a tower"],["يقود الطائرات","يلبس زيا رسميا","يتحدث مع البرج"]],
["Object","شيء","Football","كرة قدم","Used in a game","يستعمل في لعبة",["It is round","Has black and white patches","Kicked into a goal"],["مستديرة","فيها بقع سوداء وبيضاء","تركل في مرمى"]],
["Object","شيء","Car","سيارة","It moves","يتحرك",["Has four wheels","Needs fuel","Has a steering wheel"],["لها أربع عجلات","تحتاج وقودا","لها مقود"]],
["Object","شيء","House","بيت","You live in it","تعيش فيه",["Has a roof","Has doors and windows","Has rooms"],["له سقف","له أبواب ونوافذ","فيه غرف"]],
["Animal","حيوان","Horse","حصان","People ride it","يركبه الناس",["Sleeps standing up","Has hooves","Runs fast"],["ينام واقفا","له حوافر","يركض بسرعة"]],
["Nature","طبيعة","Volcano","بركان","It is dangerous","خطير",["It erupts lava","It is a mountain","It has a crater"],["يقذف الحمم","جبل","له فوهة"]],
["Nature","طبيعة","Rainbow","قوس قزح","You see it after something","تراه بعد شيء",["Seven colors","Appears after rain","It is an arc"],["سبعة ألوان","يظهر بعد المطر","على شكل قوس"]]
];
const BAD = ["fuck","shit","bitch","sex","porn","dick","nigg","cunt","asshole","زب","كس","شرموط","عاهر","قحب","نيك","منيك","زمل"];
function clean(s){ s=String(s||"").slice(0,80); let l=s.toLowerCase(); for(const b of BAD){ if(l.includes(b)) return null; } return s; }
module.exports = { W, clean };
