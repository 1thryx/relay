use crate::{
    auth, err,
    security::{id, name},
    App, Val, R,
};
use reqwest::{Method, RequestBuilder, Response};
use serde_json::json;
pub const API: &str = "https://www.googleapis.com/drive/v3";
pub const FOLDER: &str = "application/vnd.google-apps.folder";
pub const FIELDS:&str="id,name,mimeType,size,ownedByMe,createdTime,modifiedTime,viewedByMeTime,description,parents,shared,starred,trashed,webViewLink,hasThumbnail,thumbnailLink,shortcutDetails,md5Checksum,sharedWithMeTime,permissions(id,type,role,emailAddress,displayName,expirationTime,allowFileDiscovery)";
pub fn network(e: reqwest::Error) -> String {
    if e.is_timeout() {
        "Temporary timeout. Check your connection."
    } else {
        "Temporary connection error. Check your network and try again."
    }
    .into()
}
pub async fn check(r: Response) -> R<Response> {
    let status = r.status().as_u16();
    if (200..300).contains(&status) {
        return Ok(r);
    }
    let body = r.json::<Val>().await.unwrap_or_default();
    let reason = body["error"]["errors"][0]["reason"].as_str().unwrap_or("");
    Err(match (status, reason) {
        (429, _) | (_, "rateLimitExceeded" | "userRateLimitExceeded" | "backendError") => {
            "Temporary Google rate limit. Retry shortly."
        }
        (_, "storageQuotaExceeded") => "Drive storage is full. Free up space and retry.",
        (_, "accessNotConfigured") => "Enable the Google Drive API for this Cloud project.",
        (_, "downloadQuotaExceeded") => "Google's download quota for this file has been reached.",
        (401, _) => "Google authorization expired. Reconnect the account.",
        (403, _) => {
            "Drive denied permission. Check your access mode, file permissions and sharing policy."
        }
        (404, _) => {
            "File unavailable. It may have moved, been deleted, or be outside Rivlea’s access."
        }
        (408 | 500..=599, _) => "Temporary Google service error. Try again shortly.",
        (400, _) => "Drive could not apply this request. Check the file type, name or permission.",
        _ => {
            return Err(format!(
                "Drive request failed (HTTP {status}). Refresh and try again."
            ))
        }
    }
    .into())
}
pub async fn api(r: RequestBuilder) -> R<Val> {
    let res = check(r.send().await.map_err(network)?).await?;
    if res.status().as_u16() == 204 {
        return Ok(Val::Null);
    }
    res.json()
        .await
        .map_err(|_| "Google returned an unreadable response.".into())
}
pub async fn req(s: &App, u: &str, method: Method, path: &str) -> R<RequestBuilder> {
    Ok(s.http
        .request(method, format!("{API}/{path}"))
        .bearer_auth(auth::token(s, u).await?)
        .query(&[("supportsAllDrives", "true")]))
}
pub async fn get(s: &App, u: &str, f: &str) -> R<Val> {
    api(req(s, u, Method::GET, &format!("files/{}", id(f)?))
        .await?
        .query(&[("fields", FIELDS)]))
    .await
}
pub fn escape(t: &str) -> String {
    t.replace('\\', "\\\\").replace('\'', "\\'")
}
pub async fn list(s: &App, u: &str, q: &str, order: &str, cursor: &str) -> R<Val> {
    let mut r = req(s, u, Method::GET, "files").await?.query(&[
        ("q", q),
        ("pageSize", "100"),
        (
            "fields",
            &format!("nextPageToken,incompleteSearch,files({FIELDS})"),
        ),
        ("includeItemsFromAllDrives", "true"),
        ("orderBy", order),
    ]);
    if !cursor.is_empty() {
        r = r.query(&[("pageToken", cursor)])
    }
    api(r).await
}
pub async fn folder(s: &App, u: &str, parent: &str, n: &str) -> R<Val> {
    api(req(s, u, Method::POST, "files")
        .await?
        .query(&[("fields", FIELDS)])
        .json(&json!({"name":name(n)?,"mimeType":FOLDER,"parents":[id(parent)?]})))
    .await
}
#[derive(serde::Serialize, serde::Deserialize, Clone, Default)]
#[serde(default, rename_all = "camelCase")]
pub struct Access {
    pub role: String,
    pub emails: Vec<String>,
}
impl Access {
    pub fn validate(&self) -> R<()> {
        if !matches!(
            self.role.as_str(),
            "" | "private" | "reader" | "commenter" | "writer"
        ) || self.emails.len() > 100
            || self
                .emails
                .iter()
                .any(|e| !e.contains('@') || e.len() > 254 || e.contains(char::is_whitespace))
        {
            return Err("Choose a valid role and check recipient addresses.".into());
        }
        Ok(())
    }
}
pub async fn grant(s: &App, u: &str, f: &str, a: &Access) -> R<()> {
    a.validate()?;
    if a.role == "private" || a.role.is_empty() {
        return Ok(());
    }
    let path = format!("files/{}/permissions", id(f)?);
    if a.emails.is_empty() {
        let current = get(s, u, f).await?;
        let existing = current["permissions"]
            .as_array()
            .and_then(|p| p.iter().find(|v| v["type"] == "anyone"));
        if let Some(p) = existing {
            let pid = id(p["id"].as_str().unwrap_or(""))?;
            api(req(s, u, Method::PATCH, &format!("{path}/{pid}"))
                .await?
                .json(&json!({"role":a.role,"allowFileDiscovery":false})))
            .await?;
        } else {
            api(req(s, u, Method::POST, &path)
                .await?
                .json(&json!({"type":"anyone","role":a.role,"allowFileDiscovery":false})))
            .await?;
        }
        s.db.log(u, f, &format!("Anyone with the link · {}", a.role))?;
    } else {
        for addr in &a.emails {
            api(req(s, u, Method::POST, &path)
                .await?
                .query(&[("sendNotificationEmail", "false")])
                .json(&json!({"type":"user","emailAddress":addr,"role":a.role})))
            .await?;
            s.db.log(u, f, &format!("{} · {}", addr, a.role))?;
        }
    }
    Ok(())
}
#[derive(serde::Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Action {
    About,
    Versions {
        file: String,
        cursor: String,
    },
    Get {
        file: String,
    },
    List {
        view: String,
        parent: String,
        search: String,
        sort: String,
        desc: bool,
        cursor: String,
        kind: String,
        cached: bool,
    },
    Folder {
        parent: String,
        name: String,
    },
    Rename {
        file: String,
        name: String,
    },
    Describe {
        file: String,
        text: String,
    },
    Star {
        file: String,
        value: bool,
    },
    Trash {
        file: String,
        value: bool,
    },
    Delete {
        file: String,
        confirm: String,
    },
    Move {
        file: String,
        parent: String,
    },
    Copy {
        file: String,
        name: String,
    },
    Share {
        file: String,
        access: Access,
    },
    Revoke {
        file: String,
        permission: String,
    },
    Permissions {
        file: String,
    },
    Role {
        file: String,
        permission: String,
        role: String,
    },
}
pub async fn action(s: &App, u: &str, a: Action) -> R<Val> {
    use Action::*;
    let file_path = |f: &str| -> R<String> { Ok(format!("files/{}", id(f)?)) };
    let (file,body)=match a{
    Versions{file,cursor}=>{
     let mut req=req(s,u,Method::GET,&format!("files/{}/revisions",id(&file)?)).await?.query(&[("fields","nextPageToken,revisions(id,modifiedTime,size,originalFilename,keepForever)"),("pageSize","200")]);
     if !cursor.is_empty(){req=req.query(&[("pageToken",cursor)])}
     return api(req).await
    },
    About=>return api(s.http.get(format!("{API}/about?fields=user,storageQuota")).bearer_auth(auth::token(s,u).await?)).await,
    Get{file}=>return get(s,u,&file).await,
    Folder{parent,name}=>return folder(s,u,&parent,&name).await,
    List{view,parent,search,sort,desc,cursor,kind,cached}=>{
        let mut q=format!("trashed = {}",view=="Trash");
        if !search.is_empty(){q+=&format!(" and name contains '{}'",escape(&search))}
        else{match &*view{
            "My Drive"|"Folders"=>q+=&format!(" and '{}' in parents",id(&parent)?),
            "Favorites"=>q+=" and starred = true","Shared with me"=>q+=" and sharedWithMe = true",
            "Shared Files"=>q+=" and 'me' in owners",_=>{}
        }}
        if view=="Folders"||kind=="folder"{q+=&format!(" and mimeType = '{FOLDER}'")}
        else if matches!(&*kind,"image"|"video"|"audio"|"text"|"application"){q+=&format!(" and mimeType contains '{kind}/'")}
        let order=match &*sort{"name"=>"name_natural","size"=>"quotaBytesUsed","recent"=>"viewedByMeTime","created"=>"createdTime",_=>"modifiedTime"};
        let order=format!("folder,{order}{}",if desc{" desc"}else{""});
        let key=format!("list:{q}:{order}:{cursor}:{view}");
        if cached{return Ok(s.db.cached(u,&key).and_then(|b|serde_json::from_slice(&b).ok()).unwrap_or_default())}
        let mut page=list(s,u,&q,&order,&cursor).await?;
        if view=="Shared Files"{if let Some(items)=page["files"].as_array_mut(){items.retain(|f|f["shared"]==true)}}
        for item in page["files"].as_array_mut().into_iter().flatten(){item.as_object_mut().unwrap().remove("thumbnailLink");}
        s.db.cache(u,&key,&serde_json::to_vec(&page).map_err(err)?)?;
        return Ok(page)
    }
    Rename{file,name:n}=>(file,json!({"name":name(&n)?})),
    Describe{file,text}=>(file,json!({"description":text})),
    Star{file,value}=>(file,json!({"starred":value})),
    Trash{file,value}=>(file,json!({"trashed":value})),
    Delete{file,confirm}=>{
        if confirm!="DELETE"||get(s,u,&file).await?["trashed"]!=true{return Err("Confirm deletion from Trash first.".into())}
        return api(req(s,u,Method::DELETE,&file_path(&file)?).await?).await
    }
    Move{file,parent}=>{
        let old=get(s,u,&file).await?;
        let mut r=req(s,u,Method::PATCH,&file_path(&file)?).await?.query(&[("addParents",id(&parent)?),("fields",FIELDS)]);
        if let Some(previous)=old["parents"][0].as_str(){r=r.query(&[("removeParents",previous)])}
        return api(r.json(&json!({}))).await
    }
    Copy{file,name:n}=>return api(req(s,u,Method::POST,&format!("{}/copy",file_path(&file)?)).await?.query(&[("fields",FIELDS)]).json(&json!({"name":name(&n)?}))).await,
    Share{file,access}=>{grant(s,u,&file,&access).await?;return get(s,u,&file).await}
    Permissions{file}=>return api(req(s,u,Method::GET,&format!("{}/permissions",file_path(&file)?)).await?.query(&[("fields","nextPageToken,permissions(id,type,role,emailAddress,displayName,expirationTime,allowFileDiscovery)"),("pageSize","100")])).await,
    Revoke{file,permission}=>{
        api(req(s,u,Method::DELETE,&format!("{}/permissions/{}",file_path(&file)?,id(&permission)?)).await?).await?;
        s.db.log(u,&file,"Access removed")?;return Ok(Val::Null)
    }
    Role{file,permission,role}=>{
        if !matches!(&*role,"reader"|"commenter"|"writer"){return Err("Invalid role.".into())}
        let v=api(req(s,u,Method::PATCH,&format!("{}/permissions/{}",file_path(&file)?,id(&permission)?)).await?.json(&json!({"role":role}))).await?;
        s.db.log(u,&file,&format!("Role changed to {role}"))?;return Ok(v)
    }
 };
    api(req(s, u, Method::PATCH, &file_path(&file)?)
        .await?
        .query(&[("fields", FIELDS)])
        .json(&body))
    .await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn escape_query() {
        assert_eq!(escape("a'b\\c"), "a\\'b\\\\c")
    }
    #[test]
    fn default_private() {
        assert!(Access::default().role.is_empty());
        assert!(Access {
            role: "owner".into(),
            emails: vec![]
        }
        .validate()
        .is_err());
    }
}
